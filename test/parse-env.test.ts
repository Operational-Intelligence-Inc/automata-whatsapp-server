import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { nonNegativeInteger } from '../src/config/parse-env';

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
