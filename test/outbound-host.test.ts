import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isBlockedAddress, resolvePublicHost, UnsafeHostError } from '../src/utils/safeFetchMedia';

const resolvesTo =
  (...addresses: string[]) =>
  async () =>
    addresses.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));

describe('isBlockedAddress: NAT64 (64:ff9b::/96)', () => {
  it('blocks a NAT64 address that carries a private IPv4 address', () => {
    assert.equal(isBlockedAddress('64:ff9b::a00:1'), true); // 10.0.0.1
    assert.equal(isBlockedAddress('64:ff9b::10.0.0.1'), true);
    assert.equal(isBlockedAddress('64:ff9b::7f00:1'), true); // 127.0.0.1
    assert.equal(isBlockedAddress('64:ff9b::a9fe:a9fe'), true); // 169.254.169.254
    assert.equal(isBlockedAddress('64:ff9b:0:0:0:0:c0a8:101'), true); // 192.168.1.1
  });

  it('allows a NAT64 address that carries a public IPv4 address', () => {
    assert.equal(isBlockedAddress('64:ff9b::808:808'), false); // 8.8.8.8
    assert.equal(isBlockedAddress('64:ff9b::1.1.1.1'), false);
  });

  it('still blocks the local-use NAT64 prefix and keeps the existing checks', () => {
    assert.equal(isBlockedAddress('64:ff9b:1::808:808'), true);
    assert.equal(isBlockedAddress('::ffff:10.0.0.1'), true);
    assert.equal(isBlockedAddress('fd12:3456::1'), true); // Railway private network is unique-local
    assert.equal(isBlockedAddress('2606:4700:4700::1111'), false);
    assert.equal(isBlockedAddress('8.8.8.8'), false);
  });
});

describe('resolvePublicHost (proxy host check, upstream #2915)', () => {
  it('returns the address a public host resolves to', async () => {
    assert.equal(await resolvePublicHost('proxy.example.com', resolvesTo('203.0.114.7')), '203.0.114.7');
  });

  it('accepts a public IP literal without a lookup, bracketed IPv6 included', async () => {
    const noLookup = async () => assert.fail('an IP literal must not be looked up');
    assert.equal(await resolvePublicHost('8.8.8.8', noLookup), '8.8.8.8');
    assert.equal(await resolvePublicHost('[2606:4700:4700::1111]', noLookup), '2606:4700:4700::1111');
  });

  it('refuses a private, loopback or internal host', async () => {
    for (const host of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '[::1]', '[fd12::1]']) {
      await assert.rejects(resolvePublicHost(host), UnsafeHostError, host);
    }
    await assert.rejects(resolvePublicHost('postgres.railway.internal', resolvesTo('fd12:aaaa::2')), UnsafeHostError);
  });

  it('refuses a host if any of its addresses is not public', async () => {
    await assert.rejects(resolvePublicHost('mixed.example.com', resolvesTo('8.8.8.8', '10.0.0.5')), UnsafeHostError);
  });

  it('refuses a host that does not resolve, and an empty host', async () => {
    const fails = async () => {
      throw new Error('ENOTFOUND');
    };
    await assert.rejects(resolvePublicHost('nope.invalid', fails), UnsafeHostError);
    await assert.rejects(resolvePublicHost('nothing.example.com', resolvesTo()), UnsafeHostError);
    await assert.rejects(resolvePublicHost('  ', resolvesTo('8.8.8.8')), UnsafeHostError);
    await assert.rejects(resolvePublicHost(undefined as unknown as string), UnsafeHostError);
  });
});
