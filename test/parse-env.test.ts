import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { nonNegativeInteger, onUnlessFalse, positiveInteger } from '../src/config/parse-env';

describe('nonNegativeInteger (CACHE_LOCAL_TTL, #2910)', () => {
  it('keeps 0, which means no expiry for the local cache', () => {
    assert.equal(nonNegativeInteger('0', 86400), 0);
  });

  it('reads a whole number, trimmed', () => {
    assert.equal(nonNegativeInteger('3600', 86400), 3600);
    assert.equal(nonNegativeInteger(' 60 ', 86400), 60);
  });

  it('falls back when unset, empty, negative or not a whole number', () => {
    assert.equal(nonNegativeInteger(undefined, 86400), 86400);
    assert.equal(nonNegativeInteger('', 86400), 86400);
    assert.equal(nonNegativeInteger('-1', 86400), 86400);
    assert.equal(nonNegativeInteger('1.5', 86400), 86400);
    assert.equal(nonNegativeInteger('abc', 86400), 86400);
  });
});

describe('positiveInteger (SERVER_KEEPALIVE_TIMEOUT, upstream #2813)', () => {
  it('reads a whole number above zero', () => {
    assert.equal(positiveInteger('65000', 95000), 65000);
  });

  it('falls back on 0, which would turn keep-alive off, and on anything that is not a whole number', () => {
    assert.equal(positiveInteger('0', 95000), 95000);
    assert.equal(positiveInteger(undefined, 95000), 95000);
    assert.equal(positiveInteger('-5', 95000), 95000);
    assert.equal(positiveInteger('95s', 95000), 95000);
  });
});

describe('onUnlessFalse (DATABASE_SAVE_DATA_UNREAD, #63)', () => {
  it('is on when unset, empty or anything but false', () => {
    for (const value of [undefined, '', 'true', '1', 'no']) assert.equal(onUnlessFalse(value), true);
  });

  it('is off for false in any case, trimmed', () => {
    for (const value of ['false', 'FALSE', ' False ']) assert.equal(onUnlessFalse(value), false);
  });
});
