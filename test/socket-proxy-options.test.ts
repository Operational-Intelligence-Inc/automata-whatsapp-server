import assert from 'node:assert/strict';
import http from 'node:http';
import net, { AddressInfo } from 'node:net';
import { after, before, describe, it } from 'node:test';

import { makeSocketProxyOptions } from '../src/utils/makeProxyAgent';

const listen = (server: net.Server) =>
  new Promise<number>((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port)));

describe('makeSocketProxyOptions', () => {
  const tunnels: string[] = [];
  let target: http.Server;
  let proxy: http.Server;
  let url: string;
  let proxyPort: number;

  before(async () => {
    target = http.createServer((req, res) => {
      req.resume();
      req.on('end', () => res.end(req.method));
    });
    url = `http://127.0.0.1:${await listen(target)}/`;

    proxy = http.createServer();
    proxy.on('connect', (req, client) => {
      tunnels.push(req.headers['proxy-authorization'] ?? 'no auth');
      const [host, port] = req.url.split(':');
      const upstream = net.connect(Number(port), host, () => {
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        upstream.pipe(client).pipe(upstream);
      });
      upstream.on('error', () => client.destroy());
      client.on('error', () => upstream.destroy());
    });
    proxyPort = await listen(proxy);
  });

  after(() => {
    for (const server of [target, proxy]) {
      server.closeAllConnections();
      server.close();
    }
  });

  const options = () =>
    makeSocketProxyOptions({
      host: '127.0.0.1',
      port: String(proxyPort),
      protocol: 'http',
      username: 'user',
      password: 'pass',
    });
  const auth = `Basic ${Buffer.from('user:pass').toString('base64')}`;

  it("sends a media upload (Node's http, fetchAgent as agent) through the proxy", async () => {
    tunnels.length = 0;
    const body = await new Promise<string>((resolve, reject) => {
      // As uploadWithNodeHttp in Baileys. An undici agent here throws ERR_INVALID_ARG_TYPE.
      const request = http.request(url, { method: 'POST', agent: options().fetchAgent }, (response) => {
        let text = '';
        response.on('data', (chunk) => (text += chunk));
        response.on('end', () => resolve(text));
      });
      request.on('error', reject);
      request.end('media');
    });

    assert.equal(body, 'POST');
    assert.deepEqual(tunnels, [auth]);
  });

  it('sends a catalog query (fetch, options.dispatcher) through the proxy', async () => {
    tunnels.length = 0;
    const { dispatcher } = options().options;
    const response = await fetch(url, { dispatcher } as any);

    assert.equal(await response.text(), 'GET');
    assert.deepEqual(tunnels, [auth]);
    await dispatcher.close();
  });

  it('supports SOCKS5 for both', () => {
    const { agent, fetchAgent, options } = makeSocketProxyOptions('socks5://127.0.0.1:1080');
    assert.equal(agent, fetchAgent);
    assert.equal(typeof (fetchAgent as any).addRequest, 'function');
    assert.equal(typeof options.dispatcher.dispatch, 'function');
  });
});
