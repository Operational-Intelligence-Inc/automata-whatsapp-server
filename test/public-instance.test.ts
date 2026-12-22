import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { withoutInstanceSecrets } from '../src/utils/public-instance';

describe('withoutInstanceSecrets (fetchInstances with exposure off, upstream #2736/#2916)', () => {
  const instance = {
    id: 'inst-1',
    name: 'sales',
    token: 'instance-token',
    connectionStatus: 'open',
    Chatwoot: { url: 'https://chatwoot.example.com', accountId: '1', token: 'chatwoot-token' },
    Proxy: { host: 'proxy.example.com', port: '8080', username: 'user', password: 'proxy-password' },
    Setting: { rejectCall: true, wavoipToken: 'wavoip-token' },
    Rabbitmq: { enabled: false },
    _count: { Message: 3, Contact: 2, Chat: 1 },
  };

  it('removes the instance token and the integration credentials', () => {
    const result = withoutInstanceSecrets(instance);
    assert.equal('token' in result, false);
    assert.equal('token' in result.Chatwoot, false);
    assert.equal('password' in result.Proxy, false);
    assert.equal('wavoipToken' in result.Setting, false);
  });

  it('keeps everything else', () => {
    const result = withoutInstanceSecrets(instance);
    assert.deepEqual(result.Chatwoot, { url: 'https://chatwoot.example.com', accountId: '1' });
    assert.deepEqual(result.Proxy, { host: 'proxy.example.com', port: '8080', username: 'user' });
    assert.deepEqual(result.Setting, { rejectCall: true });
    assert.deepEqual(result.Rabbitmq, { enabled: false });
    assert.equal(result.name, 'sales');
    assert.deepEqual(result._count, { Message: 3, Contact: 2, Chat: 1 });
  });

  it('does not change the instance it was given', () => {
    withoutInstanceSecrets(instance);
    assert.equal(instance.token, 'instance-token');
    assert.equal(instance.Chatwoot.token, 'chatwoot-token');
    assert.equal(instance.Proxy.password, 'proxy-password');
  });

  it('leaves missing relations as they are', () => {
    const result = withoutInstanceSecrets({ name: 'bare', token: 't', Chatwoot: null, Proxy: null });
    assert.deepEqual(result, { name: 'bare', Chatwoot: null, Proxy: null });
  });
});
