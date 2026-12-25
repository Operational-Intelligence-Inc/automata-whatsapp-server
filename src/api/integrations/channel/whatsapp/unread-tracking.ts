import { status } from '@utils/renderStatus';

/**
 * Read state of received messages (see #63).
 *
 * A received message is stored as DELIVERY_ACK (unread) and moves to READ later. On a large "Message" table that
 * second write is expensive: when an index contains "status", every change writes a new entry to every index.
 */

interface ReadStateRow {
  key?: unknown;
  messageTimestamp?: unknown;
  status?: string | null;
}

const UNREAD = status[3];
const READ = status[4];

const keyOf = (row: ReadStateRow) => (row.key ?? {}) as { remoteJid?: string; fromMe?: boolean };

/** A received message stored as unread. */
const isUnread = (row: ReadStateRow) => row.status === UNREAD && keyOf(row).fromMe === false;

/**
 * The row to store when unread tracking is off: a received message gets no status instead of DELIVERY_ACK. Nothing
 * would ever mark it read, so it would count as unread for good if tracking is turned on later.
 */
export function withoutUnreadStatus<T extends ReadStateRow>(row: T): T {
  return isUnread(row) ? { ...row, status: undefined } : row;
}

/**
 * Marks the messages of a history batch that WhatsApp already counts as read, before they are stored. `unread` holds
 * the unread count per chat; the newest that many unread messages of a chat keep DELIVERY_ACK and the rest become
 * READ. Chats without a count are left alone.
 *
 * This is the rule applyWhatsAppUnreadCounts applies to the table afterwards, and a message beyond the newest N of its
 * batch is also beyond the newest N once the batch is stored. Doing it here saves writing nearly every imported row
 * twice.
 */
export function markReadBeforeInsert<T extends ReadStateRow>(rows: T[], unread: Map<string, number>): T[] {
  const byChat = new Map<string, T[]>();
  for (const row of rows) {
    const { remoteJid } = keyOf(row);
    if (!remoteJid || !unread.has(remoteJid) || !isUnread(row)) continue;
    const chat = byChat.get(remoteJid);
    if (chat) chat.push(row);
    else byChat.set(remoteJid, [row]);
  }

  const read = new Set<T>();
  for (const [remoteJid, chat] of byChat) {
    chat
      .sort((a, b) => Number(b.messageTimestamp) - Number(a.messageTimestamp))
      .slice(Math.max(0, unread.get(remoteJid) ?? 0))
      .forEach((row) => read.add(row));
  }

  return rows.map((row) => (read.has(row) ? { ...row, status: READ } : row));
}
