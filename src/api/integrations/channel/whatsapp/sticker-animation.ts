/** Whether a WebP has an animation chunk. */
export function isAnimatedWebp(buffer: Buffer): boolean {
  if (buffer.length < 12) return false;

  return buffer.indexOf(Buffer.from('ANIM')) !== -1;
}

/**
 * Whether a sticker source is animated, so it is converted with all its frames.
 *
 * Only the name was checked (`.gif`, `.webp`), so a base64 sticker, or a URL without an extension, was always taken
 * as still and sent as its first frame (upstream #2798). Without a name to go on, the file signature decides.
 */
export function isAnimatedSticker(source: string, buffer: Buffer): boolean {
  const name = source.toLowerCase();

  if (name.includes('.gif')) return true;
  if (name.includes('.webp')) return isAnimatedWebp(buffer);

  if (buffer.length >= 6 && buffer.toString('ascii', 0, 4) === 'GIF8') return true;
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') {
    return isAnimatedWebp(buffer);
  }

  return false;
}
