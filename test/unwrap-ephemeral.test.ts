import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { unwrapEphemeral } from '../src/api/integrations/channel/whatsapp/unwrap-ephemeral';

const key = { id: 'A1', remoteJid: '123@s.whatsapp.net' };

describe('unwrapEphemeral', () => {
  it('returns the inner content, so media and edits are recognised', () => {
    const image = { key, message: { ephemeralMessage: { message: { imageMessage: { url: 'x' } } } } };
    assert.deepEqual(unwrapEphemeral(image), { key, message: { imageMessage: { url: 'x' } } });

    const edit = { key, message: { ephemeralMessage: { message: { protocolMessage: { type: 14 } } } } };
    assert.deepEqual(unwrapEphemeral(edit).message, { protocolMessage: { type: 14 } });
  });

  it('never changes the received object, which Baileys is still processing', () => {
    const received = { key, message: { ephemeralMessage: { message: { conversation: 'hi' } } } };
    unwrapEphemeral(received);
    assert.deepEqual(received, { key, message: { ephemeralMessage: { message: { conversation: 'hi' } } } });
  });

  it("keeps the envelope's messageContextInfo unless the inner message has its own", () => {
    const outer = { messageSecret: new Uint8Array([1]) };
    const inner = { messageSecret: new Uint8Array([2]) };

    assert.deepEqual(
      unwrapEphemeral({
        message: { messageContextInfo: outer, ephemeralMessage: { message: { conversation: 'hi' } } },
      }).message,
      { conversation: 'hi', messageContextInfo: outer },
    );
    assert.deepEqual(
      unwrapEphemeral({
        message: {
          messageContextInfo: outer,
          ephemeralMessage: { message: { conversation: 'hi', messageContextInfo: inner } },
        },
      }).message,
      { conversation: 'hi', messageContextInfo: inner },
    );
  });

  it('returns any other message as is', () => {
    for (const received of [
      { key, message: { conversation: 'hi' } },
      { key, message: { ephemeralMessage: {} } },
      { key, message: null },
      { key },
      undefined,
    ]) {
      assert.equal(unwrapEphemeral(received), received);
    }
  });
});
