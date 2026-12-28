import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AuthenticationCreds, BufferJSON, initAuthCreds } from 'baileys';

import {
  CredsStoreError,
  describeCredsError,
  loadOrCreateCreds,
  SessionTable,
  writeCreds,
} from '../src/utils/creds-store';

const SECRET = 'c2VjcmV0LWtleQ==';

/** What Prisma throws: a code, and a message that quotes the arguments of the call. */
const prismaError = (code: string) => Object.assign(new Error(`Invalid upsert: { creds: "${SECRET}" }`), { code });

const pairedCreds = () => ({ ...initAuthCreds(), me: { id: '1@s.whatsapp.net' }, registered: true });
const encode = (creds: unknown) => JSON.stringify(JSON.stringify(creds, BufferJSON.replacer));

/** A Session table with one possible row. Set `fail` to make every query reject with it. */
function fakeTable(row?: { creds: string | null }) {
  const table = {
    row,
    fail: undefined as Error | undefined,
    writes: 0,
    findUnique: async () => {
      if (table.fail) throw table.fail;
      return table.row ?? null;
    },
    upsert: async ({ create, update }: any) => {
      table.writes++;
      if (table.fail) throw table.fail;
      table.row = { ...(table.row ? update : create) };
      return { id: 'id' };
    },
  };
  return table;
}
type FakeTable = ReturnType<typeof fakeTable>;

const load = (table: FakeTable, create: () => AuthenticationCreds = initAuthCreds) =>
  loadOrCreateCreds(table as unknown as SessionTable, 'session', create);
const write = (table: FakeTable, creds: AuthenticationCreds) =>
  writeCreds(table as unknown as SessionTable, 'session', creds);

/** The error's code only: neither the original message nor the original error may be attached to it. */
function isSafeError(code: string) {
  return (error: any) => {
    assert.ok(error instanceof CredsStoreError);
    assert.match(error.message, new RegExp(`: ${code}$`));
    assert.equal(error.cause, undefined);
    assert.ok(!`${error.stack}${JSON.stringify(error)}`.includes(SECRET));
    return true;
  };
}

describe('stored credentials (#172)', () => {
  it('throws on a failed read, and leaves the paired credentials alone', async () => {
    const stored = encode(pairedCreds());
    const table = fakeTable({ creds: stored });
    table.fail = prismaError('P2024');

    await assert.rejects(
      load(table, () => assert.fail('created new credentials')),
      isSafeError('P2024'),
    );
    assert.equal(table.writes, 0);
    assert.equal(table.row.creds, stored);

    table.fail = undefined;
    assert.equal((await load(table)).me.id, '1@s.whatsapp.net');
  });

  it('throws on credentials it cannot decode, instead of replacing them', async () => {
    for (const creds of [SECRET, JSON.stringify(SECRET)]) {
      const table = fakeTable({ creds });

      await assert.rejects(load(table), isSafeError('SyntaxError'));
      assert.equal(table.writes, 0);
    }
  });

  it('creates and stores credentials when there is no row, or a row without credentials', async () => {
    for (const row of [undefined, { creds: null }, { creds: encode(null) }]) {
      const table = fakeTable(row);
      const created = await load(table);

      assert.equal(table.writes, 1);
      assert.equal(table.row.creds, encode(created));
      assert.deepEqual((await load(table)).noiseKey, created.noiseKey);
      assert.equal(table.writes, 1);
    }
  });

  it('does not hand out new credentials that could not be stored', async () => {
    const table = fakeTable();
    table.upsert = async () => {
      throw prismaError('P2024');
    };

    await assert.rejects(load(table), isSafeError('P2024'));
  });

  it('saves without looking the row up first, so a failed lookup cannot turn into a duplicate insert', async () => {
    const table = fakeTable({ creds: encode(initAuthCreds()) });
    table.findUnique = async () => {
      throw prismaError('P2024');
    };
    const creds = pairedCreds();

    await write(table, creds);
    assert.equal(table.row.creds, encode(creds));
  });

  it('reports a failed save by its code', async () => {
    const table = fakeTable();

    table.fail = prismaError('P2024');
    await assert.rejects(write(table, pairedCreds()), isSafeError('P2024'));

    // Prisma's error for an unreachable database has errorCode instead.
    table.fail = Object.assign(new Error(SECRET), { errorCode: 'P1001' });
    await assert.rejects(write(table, pairedCreds()), isSafeError('P1001'));
  });

  it('describes any other error by its code or name', () => {
    assert.equal(describeCredsError(prismaError('P2002')), 'P2002');
    assert.equal(describeCredsError(new TypeError(SECRET)), 'TypeError');
    assert.equal(describeCredsError(undefined), 'unknown error');
  });
});
