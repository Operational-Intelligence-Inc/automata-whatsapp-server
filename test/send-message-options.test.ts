import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mediaFileName, mentionsEveryone } from '../src/utils/send-message-options';

describe('mentionsEveryone (#2470, #2471)', () => {
  it('mentions everyone only for true or the string "true"', () => {
    assert.equal(mentionsEveryone({ mentionsEveryOne: true }), true);
    assert.equal(mentionsEveryone({ mentionsEveryOne: 'true' }), true);
  });

  it('does not for "false" (which used to mention the whole group) or other values', () => {
    assert.equal(mentionsEveryone({ mentionsEveryOne: 'false' }), false);
    assert.equal(mentionsEveryone({ mentionsEveryOne: false }), false);
    assert.equal(mentionsEveryone({ mentionsEveryOne: 1 }), false);
    assert.equal(mentionsEveryone({ mentionsEveryOne: 'yes' }), false);
    assert.equal(mentionsEveryone({}), false);
    assert.equal(mentionsEveryone(undefined), false);
  });

  it('reads everyOne, the name the request schema declares', () => {
    assert.equal(mentionsEveryone({ everyOne: true }), true);
    assert.equal(mentionsEveryone({ everyOne: false }), false);
  });

  it('lets mentionsEveryOne win when both are given', () => {
    assert.equal(mentionsEveryone({ mentionsEveryOne: false, everyOne: true }), false);
    assert.equal(mentionsEveryone({ mentionsEveryOne: true, everyOne: false }), true);
  });
});

describe('mediaFileName (#2471)', () => {
  it('accepts filename when fileName is missing', () => {
    assert.equal(mediaFileName({ filename: 'report.pdf' }), 'report.pdf');
  });

  it('lets fileName win, and ignores a filename that is not a string', () => {
    assert.equal(mediaFileName({ fileName: 'a.pdf', filename: 'b.pdf' }), 'a.pdf');
    assert.equal(mediaFileName({ filename: 42 }), undefined);
    assert.equal(mediaFileName({}), undefined);
  });
});
