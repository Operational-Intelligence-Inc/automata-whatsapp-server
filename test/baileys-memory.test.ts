import assert from 'node:assert/strict';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';

// Our memory patches (see #161) are part of Baileys since 7.4.0: a later release that loses them fails here.
// By path, since the package does not export these classes.
const load = (file: string) =>
  import(pathToFileURL(join(__dirname, '../node_modules/baileys/lib', file)).href) as Promise<any>;

const logger = { trace() {}, debug() {}, info() {}, warn() {}, error() {} };

function mappingKeys() {
  const data: Record<string, string> = {};
  const keys = {
    get: async (_type: string, ids: string[]) =>
      Object.fromEntries(ids.filter((id) => id in data).map((id) => [id, data[id]])),
    set: async (values: any) => void Object.assign(data, values['lid-mapping']),
    transaction: async (work: () => Promise<unknown>) => work(),
  };
  return keys;
}

const contacts = Array.from({ length: 60000 }, (_, i) => ({
  pn: `${12120000000 + i}@s.whatsapp.net`,
  lid: `${100000000000000 + i}@lid`,
}));

describe('Baileys memory limits', () => {
  it('bounds the LID map and still resolves a batch larger than it, both ways, without a USync', async () => {
    const { LIDMappingStore } = await load('Signal/lid-mapping.js');
    let usyncs = 0;
    const keys = mappingKeys();
    const store = new LIDMappingStore(keys, logger, async () => {
      usyncs++;
      return [];
    });

    await store.storeLIDPNMappings(contacts);
    assert.ok(store.mappingCache.size <= 50000, `cache holds ${store.mappingCache.size}`);

    // Cold cache: every mapping comes from the key store, in one batch that does not fit the cache.
    store.mappingCache.close();
    const lids = await store.getLIDsForPNs(contacts.map(({ pn }) => pn));
    assert.deepEqual(new Set(lids.map(({ lid }: any) => lid)), new Set(contacts.map(({ lid }) => lid)));
    assert.equal(usyncs, 0);

    store.mappingCache.close();
    const pns = await store.getPNsForLIDs(contacts.map(({ lid }) => lid));
    assert.equal(pns.length, contacts.length);
    store.close();
  });

  it('keeps each message secret in memory of its own', async () => {
    const { MessageSecretStore } = await load('Utils/message-secret-store.js');
    const keys = { get: async () => ({}), set: async () => undefined };
    const store = new MessageSecretStore(keys, () => '1@s.whatsapp.net', logger);
    const key = { remoteJid: '2@s.whatsapp.net', id: 'A', fromMe: false };
    const secret = Buffer.from('ab'.repeat(32), 'hex');

    store.remember(key, { conversation: 'x', messageContextInfo: { messageSecret: secret } }, 1);

    const { messageSecret } = await store.get(key);
    assert.deepEqual(Buffer.from(messageSecret), secret);
    assert.equal(messageSecret.buffer.byteLength, 32);
    store.close();
  });
});
