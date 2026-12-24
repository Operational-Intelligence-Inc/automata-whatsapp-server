// From the Prisma runtime rather than the generated client (Prisma.sql is the same function), so this module and
// its unit tests load before `prisma generate` has run.
import { Sql, sqltag } from '@prisma/client/runtime/library';

import { chatJidsOf, fromMeOf, MessageKeyLike, normalizeJid } from './message-lookup';

/**
 * Deleted messages keep no content (see #151).
 *
 * When a message is deleted for everyone (a REVOKE), its row stays as a tombstone: key (with `deleted: true`),
 * instanceId, messageType, messageTimestamp, status 'DELETED', source, pushName and participant. Its content goes:
 * `message` becomes TOMBSTONE_MESSAGE (the column is NOT NULL), contextInfo is cleared, and its media is removed.
 * Copies of the same content go too: the new text of stored edits that target it, and its HD dual-upload copies.
 *
 * Readers can still count deletions and show a placeholder, but can't read what the sender retracted.
 *
 * Kept free of the app's module graph so the tests can load it without a database or Baileys socket.
 */

/** What a deleted message's `message` column holds. No text, caption, media keys, URLs or quoted message. */
export const TOMBSTONE_MESSAGE: Readonly<{ deleted: true }> = Object.freeze({ deleted: true });

/** Wrappers a stored message's protocolMessage can sit in. */
const WRAPPERS = ['ephemeralMessage', 'editedMessage', 'associatedChildMessage'] as const;

/**
 * Association types of a dual upload: a second, higher-quality copy of a photo or video, sent as its own message
 * that names the original as parentMessageKey (HD_VIDEO_DUAL_UPLOAD 5, HD_IMAGE_DUAL_UPLOAD 10,
 * HEVC_VIDEO_DUAL_UPLOAD 19, and 21-25 in Baileys' MessageAssociation types). A REVOKE names only the original, so
 * its copies are wiped with it.
 */
const DUAL_UPLOAD_TYPES = new Set<number | string>([
  5,
  10,
  19,
  21,
  22,
  23,
  24,
  25,
  'HD_VIDEO_DUAL_UPLOAD',
  'HD_IMAGE_DUAL_UPLOAD',
  'HEVC_VIDEO_DUAL_UPLOAD',
  'AV1_VIDEO_DUAL_UPLOAD',
  'STREAMED_HD_VIDEO_DUAL_UPLOAD',
  'ORIGINAL_VIDEO_DUAL_UPLOAD',
  'ORIGINAL_IMAGE_DUAL_UPLOAD',
  'STREAMED_HEVC_VIDEO_DUAL_UPLOAD',
]);

type Json = Record<string, any>;

const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);

/** The protocolMessage a message carries, at the top or inside an ephemeral, edited or associated-child wrapper. */
export function protocolMessageOf(message: unknown): Json | undefined {
  let current = message;
  for (let depth = 0; depth < 4 && isObject(current); depth++) {
    if (isObject(current.protocolMessage)) {
      return current.protocolMessage;
    }
    const wrapper = WRAPPERS.map((name) => (current as Json)[name]).find((value) => isObject(value?.message));
    current = wrapper?.message;
  }
  return undefined;
}

/**
 * What a protocol message does to the message it names. An absent type is REVOKE (0): protobuf leaves the default
 * value out. Stored rows may carry the enum as a number or, once serialised by name, as a string.
 */
export function protocolKindOf(protocolMessage: Json | undefined): 'revoke' | 'edit' | undefined {
  if (!protocolMessage?.key?.id) {
    return undefined;
  }
  const type = protocolMessage.type;
  if (type === undefined || type === null || type === 0 || type === 'REVOKE') {
    return 'revoke';
  }
  if (type === 14 || type === 'MESSAGE_EDIT') {
    return 'edit';
  }
  return undefined;
}

/** A stored or incoming row, as far as revokes are concerned. */
export type MessageRowLike = {
  key?: MessageKeyLike & { participant?: string | null; participantAlt?: string | null; deleted?: boolean };
  message?: unknown;
  participant?: string | null;
  messageTimestamp?: number | null;
};

/** A revoke: who sent it (`sender`, the protocol message's own key) and the stored message it deletes. */
export type Revoke = {
  sender: NonNullable<MessageRowLike['key']>;
  senderParticipant?: string | null;
  target: MessageKeyLike;
  /** Whether the sender is an admin of the group, once looked up. */
  senderIsAdmin?: boolean;
};

/**
 * The revoke a row carries, if it is one. The target is the inner key's id in the chat and direction of the outer
 * key: that is how Baileys resolves it, since the inner key is written from the sender's perspective.
 */
export function revokeOf(row: MessageRowLike): Revoke | undefined {
  const protocolMessage = protocolMessageOf(row?.message);
  if (protocolKindOf(protocolMessage) !== 'revoke' || !row.key) {
    return undefined;
  }
  return {
    sender: row.key,
    senderParticipant: row.participant,
    target: {
      remoteJid: row.key.remoteJid,
      remoteJidAlt: row.key.remoteJidAlt,
      id: protocolMessage.key.id,
      fromMe: fromMeOf(row.key),
    },
  };
}

/** The normalised JIDs a revoke's sender goes by in a group (LID and phone-number forms). */
export function senderJidsOf(revoke: Revoke): Set<string> {
  return jidSet(revoke.sender.participant, revoke.sender.participantAlt, revoke.senderParticipant);
}

function jidSet(...jids: (string | null | undefined)[]): Set<string> {
  return new Set(jids.filter((jid): jid is string => typeof jid === 'string' && jid.length > 0).map(normalizeJid));
}

/**
 * Whether a revoke's sender may delete the message, as the official client decides it. Wiping is irreversible, so a
 * crafted revoke must not erase someone else's message.
 *
 * - Our own revokes (fromMe) come from one of our devices: WhatsApp checked them there.
 * - In a 1:1 chat, the lookup already matched the chat and direction, so the sender is the author.
 * - In a group, the sender must be the author, or an admin of the group (`senderIsAdmin`, or a member of
 *   `groupAdmins`, normalised JIDs).
 */
export function mayRevoke(
  revoke: Revoke,
  targetKey: NonNullable<MessageRowLike['key']>,
  groupAdmins?: ReadonlySet<string>,
): boolean {
  if (fromMeOf(revoke.sender) !== fromMeOf(targetKey)) {
    return false;
  }
  if (fromMeOf(revoke.sender) || !revoke.sender.remoteJid?.endsWith('@g.us')) {
    return true;
  }
  if (revoke.senderIsAdmin === true) {
    return true;
  }
  const senders = senderJidsOf(revoke);
  const authors = jidSet(targetKey.participant, targetKey.participantAlt);
  return [...senders].some((jid) => authors.has(jid) || !!groupAdmins?.has(jid));
}

/** The id of the message a stored edit targets, if the row is an edit. */
export function editTargetIdOf(message: unknown): string | undefined {
  const protocolMessage = protocolMessageOf(message);
  return protocolKindOf(protocolMessage) === 'edit' ? protocolMessage.key.id : undefined;
}

/** The id of the original a dual-upload copy (HD photo or video) belongs to, if the message is one. */
export function dualUploadParentIdOf(message: unknown): string | undefined {
  if (!isObject(message)) {
    return undefined;
  }
  const contexts = [message.messageContextInfo, message.associatedChildMessage?.message?.messageContextInfo];
  for (const context of contexts) {
    const association = context?.messageAssociation;
    if (DUAL_UPLOAD_TYPES.has(association?.associationType) && association?.parentMessageKey?.id) {
      return association.parentMessageKey.id;
    }
  }
  return undefined;
}

/** Whether two keys name the same chat, counting the LID/PN alternate. */
export function sameChat(a: MessageKeyLike, b: MessageKeyLike): boolean {
  const jids = new Set(chatJidsOf(a));
  return chatJidsOf(b).some((jid) => jids.has(jid));
}

/** Whether a stored row is the message a revoke deletes: same id, chat and direction, and not a protocol message. */
export function isTargetOf(row: MessageRowLike, target: MessageKeyLike): boolean {
  return (
    !!row?.key?.id &&
    row.key.id === target.id &&
    fromMeOf(row.key) === fromMeOf(target) &&
    sameChat(row.key, target) &&
    !protocolMessageOf(row.message)
  );
}

/** A message's key, marked deleted. */
export function tombstoneKey<T extends object>(key: T | null | undefined): T & { deleted: true } {
  return { ...((isObject(key) ? key : {}) as T), deleted: true };
}

/** A row to insert, turned into its tombstone. contextInfo is left out so the column stays NULL. */
export function tombstoneRow<T extends MessageRowLike & { contextInfo?: unknown; status?: string | null }>(row: T): T {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { contextInfo: _contextInfo, ...rest } = row;
  return { ...rest, key: tombstoneKey(row.key), message: { ...TOMBSTONE_MESSAGE }, status: 'DELETED' } as T;
}

/**
 * A stored edit without the new content it carried. The protocol message keeps its key and type, so the row still
 * says that the message was edited, not what it said. Copies only the objects on the way to the protocol message:
 * the rest of the row is shared, not cloned, so Buffers keep their type.
 */
export function withoutEditContent(message: unknown, depth = 0): unknown {
  if (!isObject(message) || depth > 4) {
    return message;
  }
  if (isObject(message.protocolMessage)) {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { editedMessage: _editedMessage, ...protocolMessage } = message.protocolMessage;
    return { ...message, protocolMessage };
  }
  for (const name of WRAPPERS) {
    if (isObject(message[name]?.message)) {
      return {
        ...message,
        [name]: { ...message[name], message: withoutEditContent(message[name].message, depth + 1) },
      };
    }
  }
  return message;
}

export type BatchRevokeOptions = {
  /** Revokes that arrived earlier and are still waiting for their message (see PendingRevokes). */
  pendingFor?: (key: MessageKeyLike) => Revoke | undefined;
  /** Whether the revoke's sender may delete this message: its author, or a group admin. */
  authorize: (revoke: Revoke, targetKey: NonNullable<MessageRowLike['key']>) => boolean;
};

export type BatchRevokeResult<T> = {
  rows: T[];
  /** Revokes in the batch whose message is not in it: apply them to the stored rows. */
  unresolved: Revoke[];
  /** Rows turned into tombstones, dual-upload copies included. */
  deleted: number;
  /** Revokes refused because their sender is neither the author nor a group admin. */
  rejected: number;
};

/**
 * Applies the revokes of a history-sync batch, and those still pending, to the batch before it is stored, so a
 * deleted message's content never reaches the table. Returns the revokes whose message is not in the batch.
 */
export function applyRevokesToBatch<T extends MessageRowLike & { contextInfo?: unknown; status?: string | null }>(
  rows: T[],
  options: BatchRevokeOptions,
): BatchRevokeResult<T> {
  const result: BatchRevokeResult<T> = { rows: [...rows], unresolved: [], deleted: 0, rejected: 0 };

  const byId = new Map<string, number[]>();
  rows.forEach((row, index) => {
    const id = row?.key?.id;
    if (id) byId.set(id, [...(byId.get(id) ?? []), index]);
  });

  const deletedKeys: MessageKeyLike[] = [];
  const remove = (index: number) => {
    const row = result.rows[index];
    if (row.status === 'DELETED' && (row.message as Json)?.deleted === true) return;
    result.rows[index] = tombstoneRow(row);
    deletedKeys.push(row.key);
    result.deleted++;
  };

  const tryRevoke = (revoke: Revoke, index: number) => {
    if (options.authorize(revoke, result.rows[index].key)) {
      remove(index);
    } else {
      result.rejected++;
    }
  };

  for (const row of rows) {
    const revoke = revokeOf(row);
    if (!revoke) continue;
    const targets = (byId.get(revoke.target.id) ?? []).filter((index) => isTargetOf(rows[index], revoke.target));
    if (!targets.length) {
      result.unresolved.push(revoke);
      continue;
    }
    targets.forEach((index) => tryRevoke(revoke, index));
  }

  if (options.pendingFor) {
    rows.forEach((row, index) => {
      if (!row?.key?.id || protocolMessageOf(row.message)) return;
      const pending = options.pendingFor(row.key);
      if (pending && isTargetOf(row, pending.target)) tryRevoke(pending, index);
    });
  }

  if (!deletedKeys.length) {
    return result;
  }

  const deletedIn = (id: string | undefined, key: MessageKeyLike) =>
    !!id && deletedKeys.some((deleted) => deleted.id === id && sameChat(deleted, key));

  result.rows.forEach((row, index) => {
    if (!row?.key) return;
    if (deletedIn(dualUploadParentIdOf(row.message), row.key)) {
      remove(index);
    } else if (deletedIn(editTargetIdOf(row.message), row.key)) {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { contextInfo: _contextInfo, ...rest } = row;
      result.rows[index] = { ...rest, message: withoutEditContent(row.message) } as T;
    }
  });

  return result;
}

/** How far from the deleted message its copies are looked for: edits are allowed 15 minutes, HD copies come with it. */
export const RELATED_WINDOW_SECONDS = 24 * 60 * 60;

/**
 * The rows in a deleted message's chat that copy its content: stored edits that target it, and its dual-upload
 * copies. Also returns stored revokes of it, which the caller leaves alone (they carry no content). Filtered on the
 * chat first, which "Message_instanceId_key_unique" serves, and on a day either side of the message, so a large chat
 * doesn't read every row; the caller checks the kind of each row it gets back.
 */
export function relatedRowsQuery(
  instanceId: string,
  target: { id: string; key: MessageKeyLike; messageTimestamp?: number | null },
): Sql {
  const window = Number.isFinite(target.messageTimestamp)
    ? sqltag`AND "messageTimestamp" BETWEEN ${target.messageTimestamp - RELATED_WINDOW_SECONDS} AND ${
        target.messageTimestamp + RELATED_WINDOW_SECONDS
      }`
    : sqltag``;
  return sqltag`
    SELECT "id", "key", "message" FROM "Message"
    WHERE "instanceId" = ${instanceId}
    AND "key"->>'remoteJid' = ANY(${chatJidsOf(target.key)}::text[])
    AND "id" <> ${target.id}
    ${window}
    AND (
      "message"->'messageContextInfo'->'messageAssociation'->'parentMessageKey'->>'id' = ${target.key.id}
      OR "message"->'associatedChildMessage'->'message'->'messageContextInfo'->'messageAssociation'->'parentMessageKey'->>'id' = ${target.key.id}
      OR "message"->'protocolMessage'->'key'->>'id' = ${target.key.id}
      OR "message"->'editedMessage'->'message'->'protocolMessage'->'key'->>'id' = ${target.key.id}
      OR "message"->'associatedChildMessage'->'message'->'protocolMessage'->'key'->>'id' = ${target.key.id}
    )
  `;
}

export type PendingRevokesOptions = {
  /** How long a revoke waits for its message. */
  ttlMs?: number;
  /** Most revokes kept at once; the oldest are dropped past it. */
  maxEntries?: number;
  now?: () => number;
};

/**
 * Revokes that arrived before the message they delete (a live revoke of a message history sync has not stored yet,
 * or a history batch holding the revoke but not the message). The message is wiped when it is stored. Kept in
 * memory: a restart in between loses them, and that message is stored with its content.
 */
export class PendingRevokes {
  // Insertion order is expiry order: an entry gets its expiry when it is inserted.
  private readonly entries = new Map<string, { expiresAt: number; revokes: Revoke[] }>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;

  constructor(options: PendingRevokesOptions = {}) {
    this.ttlMs = options.ttlMs ?? 3 * 24 * 60 * 60 * 1000;
    this.maxEntries = options.maxEntries ?? 10_000;
    this.now = options.now ?? Date.now;
  }

  public get size(): number {
    this.dropExpired();
    return this.entries.size;
  }

  public add(revoke: Revoke): void {
    const id = revoke?.target?.id;
    if (!id) return;
    this.dropExpired();
    const existing = this.entries.get(id);
    this.entries.delete(id);
    this.entries.set(id, { expiresAt: this.now() + this.ttlMs, revokes: [...(existing?.revokes ?? []), revoke] });
    while (this.entries.size > this.maxEntries) {
      this.entries.delete(this.entries.keys().next().value);
    }
  }

  /** The pending revoke of this message, if any. It stays pending until `forget`. */
  public find(key: MessageKeyLike): Revoke | undefined {
    if (!key?.id) return undefined;
    this.dropExpired();
    return this.entries.get(key.id)?.revokes.find((revoke) => isTargetOf({ key }, revoke.target));
  }

  public forget(key: MessageKeyLike): void {
    const entry = key?.id ? this.entries.get(key.id) : undefined;
    if (!entry) return;
    entry.revokes = entry.revokes.filter((revoke) => !isTargetOf({ key }, revoke.target));
    if (!entry.revokes.length) this.entries.delete(key.id);
  }

  private dropExpired(): void {
    const now = this.now();
    for (const [id, entry] of this.entries) {
      if (entry.expiresAt > now) break;
      this.entries.delete(id);
    }
  }
}
