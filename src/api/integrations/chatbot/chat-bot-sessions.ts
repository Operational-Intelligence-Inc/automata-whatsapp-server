/**
 * Filter for the bot sessions of one chat in one instance.
 *
 * Every tenant's sessions share one table. A filter on `remoteJid` alone let any instance token delete or close the
 * bot sessions of that number in every other instance. Prisma drops an `undefined` field from a filter instead of
 * matching nothing, so a missing id would widen the change the same way. That is why this throws instead.
 */
export function chatBotSessions(instanceId: string | undefined, remoteJid: string | undefined) {
  if (!instanceId || !remoteJid) {
    throw new Error('A bot session change needs both the instance and the chat');
  }

  return { instanceId, remoteJid, botId: { not: null } };
}
