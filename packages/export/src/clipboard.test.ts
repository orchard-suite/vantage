import { expect, test } from 'bun:test';
import { unzlibSync } from 'fflate';
import { clipboardPng } from './clipboard.ts';
import { icons, layoutsOf } from './fixture.test-helper.ts';

/** Alpha of the top left pixel of an RGBA PNG: the first pixel of the first scanline has no neighbours, so every PNG filter leaves it raw. */
function firstPixelAlpha(png: Uint8Array): number {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const idat: Uint8Array[] = [];
  let off = 8;
  while (off < png.length) {
    const len = view.getUint32(off);
    const type = String.fromCharCode(...png.subarray(off + 4, off + 8));
    if (type === 'IHDR') expect(png[off + 8 + 9]).toBe(6);
    if (type === 'IDAT') idat.push(png.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  return unzlibSync(Buffer.concat(idat.map((c) => Buffer.from(c))))[4]!;
}

test('a copied picture asked for without a background pastes clear, and with one pastes opaque', () => {
  const [layout] = layoutsOf('shop', ['context']);
  expect(firstPixelAlpha(clipboardPng(layout!, { icons, scale: 1 }))).toBe(255);
  expect(firstPixelAlpha(clipboardPng(layout!, { icons, scale: 1, transparent: true }))).toBe(0);
});
