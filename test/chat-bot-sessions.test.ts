import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { chatBotSessions } from '../src/api/integrations/chatbot/chat-bot-sessions';

describe('chatBotSessions', () => {
  it("limits a change to the caller's instance and chat", () => {
    assert.deepEqual(chatBotSessions('inst-1', '5511999999999@s.whatsapp.net'), {
      instanceId: 'inst-1',
      remoteJid: '5511999999999@s.whatsapp.net',
      botId: { not: null },
    });
  });

  it("leaves another instance's session with the same number alone", () => {
    const sessions = [
      { instanceId: 'inst-1', remoteJid: 'a@s.whatsapp.net', botId: 'bot-1' },
      { instanceId: 'inst-2', remoteJid: 'a@s.whatsapp.net', botId: 'bot-2' },
      { instanceId: 'inst-1', remoteJid: 'b@s.whatsapp.net', botId: 'bot-1' },
      { instanceId: 'inst-1', remoteJid: 'a@s.whatsapp.net', botId: null },
    ];
    const where = chatBotSessions('inst-1', 'a@s.whatsapp.net');
    const matched = sessions.filter(
      (s) => s.instanceId === where.instanceId && s.remoteJid === where.remoteJid && s.botId !== null,
    );

    assert.deepEqual(matched, [sessions[0]]);
  });

  it('refuses a missing instance or chat, which Prisma would drop from the filter and match everything', () => {
    assert.throws(() => chatBotSessions(undefined, 'a@s.whatsapp.net'));
    assert.throws(() => chatBotSessions('', 'a@s.whatsapp.net'));
    assert.throws(() => chatBotSessions('inst-1', undefined));
    assert.throws(() => chatBotSessions('inst-1', ''));
  });
});
