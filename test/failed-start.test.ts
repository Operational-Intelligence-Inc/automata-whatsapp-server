import assert from 'node:assert/strict';
import { afterEach, before, beforeEach, describe, it, mock } from 'node:test';

const flush = async () => {
  for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve));
};

/** The real service, with the database, the socket and the settings replaced: only its retry logic runs. */
describe('a connection that cannot read the credentials (#172)', () => {
  let BaileysStartupService: any;
  let service: any;
  let databaseDown: boolean;
  let sockets: (string | undefined)[];

  before(async () => {
    // The configuration refuses to load without a key.
    process.env.AUTHENTICATION_API_KEY ??= 'a-key-only-for-this-test-0123456789';
    ({ BaileysStartupService } = await import('../src/api/integrations/channel/whatsapp/whatsapp.baileys.service'));
  });

  beforeEach(async () => {
    const { configService } = await import('../src/config/env.config');
    const { default: EventEmitter2 } = await import('eventemitter2');
    const prisma = { instance: { update: mock.fn(async () => ({})) } };

    service = new BaileysStartupService(configService, new EventEmitter2(), prisma, {}, {}, {}, {});
    service.setInstance({ instanceName: 'test', instanceId: 'test-id' });
    databaseDown = true;
    sockets = [];

    for (const name of ['error', 'warn', 'info', 'log', 'verbose']) service.logger[name] = () => {};
    for (const name of ['loadChatwoot', 'loadSettings', 'loadWebhook', 'loadProxy']) service[name] = () => {};
    service.messageProcessor.mount = () => {};
    service.sendDataWebhook = mock.fn();
    service.defineAuthState = async () => {
      if (databaseDown) throw new Error('Could not read the credentials');
      sockets.push(service.phoneNumber);
      // Far enough: the socket itself is not under test.
      return new Promise(() => {});
    };
    mock.timers.enable({ apis: ['setTimeout'] });
  });

  afterEach(() => {
    service.stopBackgroundWork();
    mock.timers.reset();
  });

  /** Runs the timers up to `ms` from now, one step at a time so that each attempt can schedule the next. */
  const advance = async (ms: number) => {
    for (let passed = 0; passed < ms; passed += 500) {
      mock.timers.tick(500);
      await flush();
    }
  };

  const connectors: [string, () => Promise<unknown>][] = [
    ['connect', () => service.connectToWhatsapp('5511999999999')],
    ['restart', () => service.restart()],
    ['reload', () => service.reloadConnection()],
  ];

  for (const [name, connect] of connectors) {
    it(`${name}: fails, reads 'connecting' and connects once the database is back`, async () => {
      service.stateConnection = { state: 'open' };

      await assert.rejects(connect);
      assert.equal(service.connectionStatus.state, 'connecting');
      await advance(5_000);
      assert.equal(sockets.length, 0);

      databaseDown = false;
      await advance(10_000);
      assert.equal(sockets.length, 1);
    });
  }

  it('startup: keeps trying until the database is back', async () => {
    service.autoConnect();
    await advance(5_000);
    assert.equal(service.connectionStatus.state, 'connecting');

    databaseDown = false;
    await advance(10_000);
    assert.equal(sockets.length, 1);
  });

  it('asks for the pairing code of the same number when it retries', async () => {
    await assert.rejects(service.connectToWhatsapp('5511999999999'));
    databaseDown = false;
    await advance(2_000);

    assert.deepEqual(sockets, ['5511999999999']);
  });

  it('keeps the paired credentials it holds, so the session still counts as paired', async () => {
    const authState = { state: { creds: { account: {} } } };
    service.instance.authState = authState;

    await assert.rejects(service.connectToWhatsapp());
    assert.equal(service.instance.authState, authState);
  });

  it('does not come back after a logout or delete during the failing attempt', async () => {
    let fail: (error: Error) => void;
    service.defineAuthState = () => new Promise((_, reject) => (fail = reject));

    const connecting = service.connectToWhatsapp();
    await flush();
    service.stopBackgroundWork();
    fail(new Error('Could not read the credentials'));
    await assert.rejects(connecting);

    assert.equal(service.reconnectTimer, undefined);
  });
});
