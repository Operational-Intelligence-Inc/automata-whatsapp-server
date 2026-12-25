/**
 * The part of a JID that says what kind of chat it is (`@s.whatsapp.net`, `@lid`, `@g.us`, `@bot`), for logs.
 * It leaves out the part that identifies the chat.
 */
export function chatType(jid: string | null | undefined): string {
  const at = jid?.lastIndexOf('@') ?? -1;
  return at === -1 ? 'unknown' : jid.slice(at);
}
