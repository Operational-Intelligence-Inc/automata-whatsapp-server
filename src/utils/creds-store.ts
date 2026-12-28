import { PrismaClient } from '@prisma/client';
import { AuthenticationCreds, BufferJSON } from 'baileys';

/** The part of prisma.session used here, so tests can pass their own. */
export type SessionTable = Pick<PrismaClient['session'], 'findUnique' | 'upsert'>;

/**
 * An error about stored credentials whose message is safe to log and to return from the API. Never attach the original
 * error to it: Prisma and JSON.parse messages can quote the credentials.
 */
export class CredsStoreError extends Error {
  public readonly name = 'CredsStoreError';

  public static from(action: 'read' | 'save' | 'delete', sessionId: string, error: any): CredsStoreError {
    return new CredsStoreError(`Could not ${action} the credentials of session ${sessionId}: ${codeOf(error)}`);
  }
}

/** What may be logged about an error raised while handling credentials: its code or name, never its message. */
export function describeCredsError(error: any): string {
  return error instanceof CredsStoreError ? error.message : codeOf(error);
}

function codeOf(error: any): string {
  // Prisma's initialization errors (e.g. P1001, database unreachable) carry errorCode instead of code.
  return error?.code ?? error?.errorCode ?? error?.name ?? 'unknown error';
}

/** Throws when the save failed, so that CredsSaver can retry it. */
export async function writeCreds(table: SessionTable, sessionId: string, creds: AuthenticationCreds): Promise<void> {
  try {
    // Encoded twice, as in every row stored so far.
    const stored = JSON.stringify(JSON.stringify(creds, BufferJSON.replacer));
    await table.upsert({
      where: { sessionId },
      create: { sessionId, creds: stored },
      update: { creds: stored },
      select: { id: true },
    });
  } catch (error) {
    throw CredsStoreError.from('save', sessionId, error);
  }
}

/** The stored credentials, or null when there are none. Throws when that is not known, or they can't be decoded. */
export async function readCreds(table: SessionTable, sessionId: string): Promise<AuthenticationCreds | null> {
  try {
    const session = await table.findUnique({ where: { sessionId } });
    return session?.creds ? JSON.parse(JSON.parse(session.creds), BufferJSON.reviver) : null;
  } catch (error) {
    throw CredsStoreError.from('read', sessionId, error);
  }
}

/**
 * The stored credentials, or new ones, stored too, when there are none. A failed read must throw: new credentials
 * written over those of a paired device would cost it its session (see #172).
 */
export async function loadOrCreateCreds(
  table: SessionTable,
  sessionId: string,
  create: () => AuthenticationCreds,
): Promise<AuthenticationCreds> {
  const stored = await readCreds(table, sessionId);
  if (stored) {
    return stored;
  }

  const creds = create();
  await writeCreds(table, sessionId, creds);
  return creds;
}
