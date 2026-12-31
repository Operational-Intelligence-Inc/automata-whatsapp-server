import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { DEFAULT_CONNECTION_CONFIG, initAuthCreds, proto } from 'baileys';
import { makeMessagesSocket } from 'baileys/lib/Socket/messages-send.js';
import P from 'pino';
import { WebSocketServer } from 'ws';

/**
 * Guards our patch to Baileys' messages-send.js. A status goes out in batches of 10 recipients that share one message
 * id (see sendMessage in whatsapp.baileys.service.ts). Since 7.3.1 Baileys refuses a retry request from anyone not
 * recorded as a recipient, and it recorded only the batch sent last.
 */
describe('Baileys status retry recipients (patched)', () => {
  const STATUS = 'status@broadcast';
  const [ME, A, B, C, D] = [1, 2, 3, 4, 5].map((n) => `1555000000${n}@s.whatsapp.net`);
  const recipients = new Map<string, Set<string>>();
  const recorded = (id: string) => recipients.get(`${STATUS}\u0000${id}`);

  let server: WebSocketServer;
  let sock: ReturnType<typeof makeMessagesSocket>;

  const send = (messageId: string, statusJidList: string[]) =>
    sock.relayMessage(STATUS, proto.Message.create({ conversation: 'hi' }), { messageId, statusJidList });

  before(async () => {
    // Accepts the connection and never answers: enough for a send, which only needs an open socket.
    server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    await new Promise((resolve) => server.once('listening', resolve));

    const stored = new Map<string, any>();
    const creds = { ...initAuthCreds(), me: { id: ME.replace('@', ':1@') } };
    const keys = {
      get: async (type: string, ids: string[]) =>
        Object.fromEntries(
          ids.filter((id) => stored.has(`${type}:${id}`)).map((id) => [id, stored.get(`${type}:${id}`)]),
        ),
      set: async (data: Record<string, Record<string, any>>) => {
        for (const type in data) for (const id in data[type]) stored.set(`${type}:${id}`, data[type][id]);
      },
    };

    sock = makeMessagesSocket(
      {
        ...DEFAULT_CONNECTION_CONFIG,
        waWebSocketUrl: `ws://127.0.0.1:${(server.address() as any).port}`,
        logger: P({ level: 'silent' }),
        // The handshake is never answered; its default 20 s timer would keep the test process alive that long.
        connectTimeoutMs: 2000,
        auth: { creds, keys },
        // Every user has one device, so nothing is asked of the server.
        userDevicesCache: {
          get: async (key: string) => [{ user: key.split('@')[0], server: 's.whatsapp.net', device: 0 }],
          set: async () => undefined,
          del: async () => undefined,
          flushAll: async () => undefined,
        },
        makeSignalRepository: () => ({
          lidMapping: { getLIDForPN: async () => null, getPNForLID: async () => null, getLIDsForPNs: async () => [] },
          validateSession: async () => ({ exists: true }),
          encryptMessage: async () => ({ type: 'msg', ciphertext: Buffer.alloc(8) }),
          encryptGroupMessage: async () => ({
            ciphertext: Buffer.alloc(8),
            senderKeyDistributionMessage: Buffer.alloc(8),
          }),
          jidToSignalProtocolAddress: (jid: string) => jid,
        }),
      } as any,
      new Map(),
      undefined,
      recipients as any,
    );
    // No handshake: the server never answers it, and since 7.4.0 Baileys refuses to send while one is running.
    sock.ws.removeAllListeners('open');
    while (!sock.ws.isOpen) await new Promise((resolve) => setTimeout(resolve, 5));
  });

  after(async () => {
    await sock?.end(undefined);
    for (const client of server.clients) client.terminate();
    await new Promise((resolve) => server.close(resolve));
  });

  it('keeps the recipients of every batch sent under one id', async () => {
    await send('ONE', [A]);
    await Promise.all([send('ONE', [B]), send('ONE', [C])]);

    for (const jid of [A, B, C]) assert.ok(recorded('ONE')?.has(jid), `${jid} is recorded`);
    assert.ok(!recorded('ONE')?.has(D));
  });

  it('does not mix the recipients of different ids', async () => {
    await send('TWO', [C]);
    await send('THREE', [D]);
    await send('TWO', [A]);

    assert.ok(recorded('TWO')?.has(A) && recorded('TWO')?.has(C));
    assert.ok(!recorded('TWO')?.has(B) && !recorded('TWO')?.has(D));
    assert.ok(!recorded('THREE')?.has(A) && !recorded('THREE')?.has(C));
  });
});
