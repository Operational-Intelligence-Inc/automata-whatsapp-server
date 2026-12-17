import type { proto } from 'baileys';

/**
 * A message sent in a chat with disappearing messages can arrive wrapped in an `ephemeralMessage` envelope, which hides
 * its real type: media is not recognised as media, an edit not as an edit. Returns the message with its inner content
 * instead, as a copy: the object belongs to Baileys, which is still processing it. Any other message is returned as is.
 *
 * The envelope's messageContextInfo is kept when the inner message has none: it holds the messageSecret that poll
 * votes and encrypted edits need.
 */
export function unwrapEphemeral<T extends { message?: proto.IMessage | null }>(received: T): T {
  const inner = received?.message?.ephemeralMessage?.message;
  if (!inner) {
    return received;
  }

  const messageContextInfo = inner.messageContextInfo ?? received.message.messageContextInfo;

  return { ...received, message: { ...inner, ...(messageContextInfo ? { messageContextInfo } : {}) } };
}
