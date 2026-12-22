/**
 * Whether POST /chat/markMessageAsRead sends a read receipt for a message in this chat.
 *
 * It used to accept groups and `@s.whatsapp.net` only, so reads in `@lid` chats, which are now most one-to-one chats,
 * were dropped without an error (upstream #2418). Broadcast lists, status and channels take no read receipt.
 * Same checks as Baileys' isJidBroadcast and isJidNewsletter, kept local so this module loads without Baileys.
 */
export function sendsReadReceipt(remoteJid: string | undefined) {
  return !!remoteJid && !remoteJid.endsWith('@broadcast') && !remoteJid.endsWith('@newsletter');
}
