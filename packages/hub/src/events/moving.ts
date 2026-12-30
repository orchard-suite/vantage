/** Whether a picture moves. A reader sees only its first frame, so a secret in a later one would pass; a moving picture is never read as a still. */

const ascii = (b: Uint8Array, at: number, n: number): string => String.fromCharCode(...b.subarray(at, at + n));

/** How many frames a GIF holds, counted to two: each block is walked by the length it gives, never searched for. */
function gifFrames(b: Uint8Array): number {
  const table = (flags: number): number => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  /** Past a run of sub-blocks, each its length and then its bytes, ended by an empty one. */
  const past = (at: number): number => {
    while (at < b.length && b[at]) at += b[at]! + 1;
    return at + 1;
  };
  let at = 13 + table(b[10] ?? 0);
  let frames = 0;
  while (at < b.length && frames < 2) {
    if (b[at] === 0x21) at = past(at + 2);
    else if (b[at] === 0x2c) {
      frames++;
      at = past(at + 11 + table(b[at + 9] ?? 0));
    } else break;
  }
  return frames;
}

export function moves(b: Uint8Array, type: string): boolean {
  if (type === 'image/gif') return gifFrames(b) > 1;
  // An animated WebP says so in the flags of its extended header.
  if (type === 'image/webp') return ascii(b, 12, 4) === 'VP8X' && ((b[20] ?? 0) & 2) !== 0;
  if (type !== 'image/png') return false;
  // An animated PNG says so in a chunk before its first picture.
  for (let at = 8; at + 8 <= b.length; ) {
    const name = ascii(b, at + 4, 4);
    if (name === 'acTL') return true;
    if (name === 'IDAT') return false;
    at += 12 + ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) ;
    if (at < 8) return false;
  }
  return false;
}
