import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { markReadBeforeInsert, withoutUnreadStatus } from '../src/api/integrations/channel/whatsapp/unread-tracking';

const row = (id: string, remoteJid: string, messageTimestamp: number, status = 'DELIVERY_ACK', fromMe = false) => ({
  key: { id, remoteJid, fromMe },
  messageTimestamp,
  status,
});
const statuses = (rows: ReturnType<typeof row>[]) => Object.fromEntries(rows.map((r) => [r.key.id, r.status]));

describe('markReadBeforeInsert (#63)', () => {
  it('keeps the newest N of a chat unread and marks the rest read, whatever the order of the batch', () => {
    const rows = [row('old', 'a', 1), row('newest', 'a', 4), row('mid', 'a', 2), row('new', 'a', 3)];

    assert.deepEqual(statuses(markReadBeforeInsert(rows, new Map([['a', 2]]))), {
      old: 'READ',
      newest: 'DELIVERY_ACK',
      mid: 'READ',
      new: 'DELIVERY_ACK',
    });
  });

  it('marks everything read for a count of 0, and nothing when the count covers the batch', () => {
    const rows = [row('a1', 'a', 1), row('b1', 'b', 1)];

    assert.deepEqual(
      statuses(
        markReadBeforeInsert(
          rows,
          new Map([
            ['a', 0],
            ['b', 5],
          ]),
        ),
      ),
      { a1: 'READ', b1: 'DELIVERY_ACK' },
    );
  });

  it('leaves sent messages, other statuses and chats without a count alone, and does not count them', () => {
    const rows = [
      row('sent', 'a', 9, 'DELIVERY_ACK', true),
      row('deleted', 'a', 8, 'DELETED'),
      row('played', 'a', 7, 'PLAYED'),
      row('unread', 'a', 6),
      row('read', 'a', 5),
      row('unknown', 'b', 1),
    ];

    assert.deepEqual(statuses(markReadBeforeInsert(rows, new Map([['a', 1]]))), {
      sent: 'DELIVERY_ACK',
      deleted: 'DELETED',
      played: 'PLAYED',
      unread: 'DELIVERY_ACK',
      read: 'READ',
      unknown: 'DELIVERY_ACK',
    });
  });

  it('keeps the order of the batch and does not change the rows passed in, which also go to the webhook', () => {
    const rows = [row('1', 'a', 1), row('3', 'a', 3), row('2', 'a', 2)];
    const result = markReadBeforeInsert(rows, new Map([['a', 0]]));

    assert.deepEqual(
      result.map((r) => r.key.id),
      ['1', '3', '2'],
    );
    assert.ok(rows.every((r) => r.status === 'DELIVERY_ACK'));
  });
});

describe('withoutUnreadStatus (#63)', () => {
  it('drops only the unread status of a received message, without changing the row passed in', () => {
    const received = row('1', 'a', 1);

    assert.equal(withoutUnreadStatus(received).status, undefined);
    assert.equal(received.status, 'DELIVERY_ACK');
  });

  it('keeps READ and DELETED, and every status of a sent message', () => {
    assert.equal(withoutUnreadStatus(row('1', 'a', 1, 'READ')).status, 'READ');
    assert.equal(withoutUnreadStatus(row('1', 'a', 1, 'DELETED')).status, 'DELETED');
    assert.equal(withoutUnreadStatus(row('1', 'a', 1, 'DELIVERY_ACK', true)).status, 'DELIVERY_ACK');
  });
});
