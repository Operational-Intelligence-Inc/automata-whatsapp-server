import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { isAnimatedSticker, isAnimatedWebp } from '../src/api/integrations/channel/whatsapp/sticker-animation';

const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(16)]);
const webp = (chunks: string) => Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP' + chunks)]);
const animatedWebp = webp('VP8XxxxxxxxxxxxxANIMxxxx');
const stillWebp = webp('VP8 xxxxxxxxxxxx');
const png = Buffer.concat([Buffer.from([0x89]), Buffer.from('PNG'), Buffer.alloc(16)]);

describe('isAnimatedSticker (#2798)', () => {
  it('detects an animated GIF or WebP sent as base64, which has no name to look at', () => {
    assert.equal(isAnimatedSticker(gif.toString('base64'), gif), true);
    assert.equal(isAnimatedSticker(animatedWebp.toString('base64'), animatedWebp), true);
  });

  it('keeps still images still', () => {
    assert.equal(isAnimatedSticker(stillWebp.toString('base64'), stillWebp), false);
    assert.equal(isAnimatedSticker(png.toString('base64'), png), false);
    assert.equal(isAnimatedSticker('https://example.com/s.png', png), false);
  });

  it('still goes by the name when there is one', () => {
    assert.equal(isAnimatedSticker('https://example.com/s.GIF', png), true);
    assert.equal(isAnimatedSticker('https://example.com/s.webp', stillWebp), false);
    assert.equal(isAnimatedSticker('https://example.com/s.webp', animatedWebp), true);
  });
});

describe('isAnimatedWebp', () => {
  it('looks for the ANIM chunk', () => {
    assert.equal(isAnimatedWebp(animatedWebp), true);
    assert.equal(isAnimatedWebp(stillWebp), false);
    assert.equal(isAnimatedWebp(Buffer.from('ANIM')), false);
  });
});
