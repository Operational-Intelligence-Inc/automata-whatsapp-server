type CallLike = { from: string; callerPn?: string };

/**
 * Where to send the msgCall reply to a call.
 *
 * A caller reached by LID is answered on their phone number when it is known (sent with the offer, or mapped), and
 * otherwise on the LID itself. A caller who never messaged this number has no mapping yet, and the reply used to go
 * to `null`, which threw and dropped the CALL webhook with it (upstream #2847). A failed lookup counts as no mapping.
 */
export async function callReplyJid(
  call: CallLike,
  phoneNumberForLid: (lid: string) => Promise<string | null | undefined>,
): Promise<string> {
  if (!call.from.endsWith('@lid')) {
    return call.from;
  }
  if (call.callerPn) {
    return call.callerPn;
  }
  const mapped = await phoneNumberForLid(call.from).catch((): null => null);
  return mapped || call.from;
}
