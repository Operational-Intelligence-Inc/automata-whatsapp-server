/**
 * Which name a "Contact" row gets, and when a later name may replace it.
 *
 * WhatsApp gives a contact up to three names, in order of precedence:
 *   1. `name`: the account's own address-book name for the contact;
 *   2. `notify`: the push name the person chose (e.g. "~ Ana");
 *   3. `verifiedName`: a business account's verified name.
 * With none of them, a new row is named by the digits of its JID. That fallback is written only on insert and never
 * replaces anything.
 *
 * "Contact" keeps one `pushName` column and does not record where its value came from, so an address-book name can't be
 * told from an older push name. The safe rule: an address-book name replaces any name; a push name or business name
 * replaces only a placeholder (no name, or the JID's digits). The cost is that a push name the person changes later
 * doesn't replace the earlier one.
 */

/** `Contact.pushName` is VARCHAR(100). */
export const CONTACT_NAME_MAX = 100;

/** Name sources by precedence, highest first. */
const NAME_SOURCES = ['name', 'notify', 'verifiedName'] as const;

export type ContactNameSource = (typeof NAME_SOURCES)[number];

export interface ContactNames {
  id?: string;
  name?: string | null;
  notify?: string | null;
  verifiedName?: string | null;
}

export interface PickedContactName {
  name: string;
  source: ContactNameSource;
}

/**
 * Makes a name from WhatsApp safe to store: drops NUL characters (Postgres refuses them), trims, and cuts to the
 * column's length by code point, so a surrogate pair is never split. Returns undefined when nothing is left.
 */
export function cleanContactName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex
  const cleaned = Array.from(value.replace(/\u0000/g, '').trim())
    .slice(0, CONTACT_NAME_MAX)
    .join('')
    .trim();
  return cleaned || undefined;
}

/**
 * `Chat.name` is VARCHAR(100) too, and its value (a group subject, or a contact's address-book or push name) comes
 * from WhatsApp just the same. Chats are inserted in batches, so one long name used to lose the whole batch (see #60).
 */
export const cleanChatName = cleanContactName;

/** The JID's local part, the digits a nameless row is stored with. */
export function fallbackContactName(jid: string): string {
  return jid.split('@')[0];
}

/** True for a stored name that is not a real name: empty, digits only, or the JID's local part. */
export function isPlaceholderContactName(pushName: string | null | undefined, jid?: string): boolean {
  const name = pushName?.trim();
  if (!name) return true;
  if (/^\d+$/.test(name)) return true;
  return !!jid && name === fallbackContactName(jid);
}

/** The best real name the contact carries, by precedence, or undefined when it carries none. */
export function pickContactName(contact: ContactNames): PickedContactName | undefined {
  for (const source of NAME_SOURCES) {
    const name = cleanContactName(contact[source]);
    if (name && !isPlaceholderContactName(name, contact.id)) return { name, source };
  }
  return undefined;
}

/** Whether `incoming` should replace the name a row already has. */
export function shouldReplaceContactName(
  existing: string | null | undefined,
  incoming: PickedContactName | undefined,
  jid?: string,
): boolean {
  if (!incoming || existing === incoming.name) return false;
  if (incoming.source === 'name') return true;
  return isPlaceholderContactName(existing, jid);
}

/**
 * The name a message gives the contact of its chat: the sender's push name, and only for a received 1:1 message. Our own
 * push name says nothing about the chat, and in a group, broadcast list or channel the sender is not the chat (Baileys
 * names group members through `contacts.update`). `key.remoteJid` must be the JID the row is stored under.
 */
export function pickMessageContactName(
  key: { remoteJid?: string | null; fromMe?: boolean | null },
  pushName: string | null | undefined,
): PickedContactName | undefined {
  if (key.fromMe !== false || !key.remoteJid || /@(g\.us|broadcast|newsletter)$/.test(key.remoteJid)) return undefined;
  return pickContactName({ id: key.remoteJid, notify: pushName });
}

/**
 * The name a contact has once `incoming` is applied, as the contact webhooks report it. Undefined for an existing row
 * with no name; a new row (`existing` null) falls back to the JID's digits.
 */
export function resolveContactName(
  existing: { pushName?: string | null } | null | undefined,
  incoming: PickedContactName | undefined,
  jid: string,
): string | undefined {
  if (!existing) return incoming?.name ?? fallbackContactName(jid);
  if (shouldReplaceContactName(existing.pushName, incoming, jid)) return incoming.name;
  return existing.pushName || undefined;
}

/**
 * Collapses a batch to one name per JID, keeping the highest-precedence one (the later one on a tie), so a batch that
 * names a contact twice can't write both.
 */
export function bestNamesByJid(contacts: ContactNames[]): Map<string, PickedContactName> {
  const rank = (source: ContactNameSource) => NAME_SOURCES.indexOf(source);
  const best = new Map<string, PickedContactName>();
  for (const contact of contacts) {
    if (!contact.id) continue;
    const picked = pickContactName(contact);
    if (!picked) continue;
    const current = best.get(contact.id);
    if (!current || rank(picked.source) <= rank(current.source)) best.set(contact.id, picked);
  }
  return best;
}

/**
 * Whether a `contacts.update` entry carries nothing "Contact" stores: no field set but `id` and `username`. Baileys
 * emits two such entries:
 *   - since 7.2.4, `{ id, username }` for every user whose username it learns: from message keys, group metadata (every
 *     participant of every group on groupFetchAllParticipating) and the blocklist. "Contact" stores no username;
 *   - since 7.3.0, `{ id, name: undefined, notify: undefined }` when the contact is deleted on another device. The row
 *     keeps its name: it can't be told whether that came from the address book or was a push name (see above).
 * Handling either would fetch a profile picture and insert a nameless row for each of those users.
 */
export function isEmptyContactUpdate(contact: object): boolean {
  return Object.entries(contact).every(([key, value]) => key === 'id' || key === 'username' || value === undefined);
}
