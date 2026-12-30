import { expect, test } from 'bun:test';
import { DARK, LIGHT } from './tokens.ts';
import { chromeFontCss, fontAsset } from './fonts.ts';
import { brandAsset } from './brand.ts';

test('every chrome text color clears 4.5:1 on every surface a person reads it on, in both themes', () => {
  for (const t of [LIGHT, DARK]) {
    const grounds = [t.bg, t.panel, t.raise, t.sunken, t.hover];
    const inks = [t.ink, t.ink2, t.muted, t.faint, t.accentInk, ...Object.values(t.lane), ...Object.values(t.change), ...Object.values(t.health)];
    const low = grounds.flatMap((g) => inks.filter((i) => contrast(i, g) < 4.5).map((i) => `${i} on ${g}`));
    expect(low).toEqual([]);
    expect(contrast(t.onAccent, t.accent)).toBeGreaterThanOrEqual(4.5);
    for (const tone of [t.warn, t.bad, t.ok]) expect(contrast(tone.ink, tone.bg)).toBeGreaterThanOrEqual(4.5);
  }
});

test('fonts and brand files are served by known name only, never a path', () => {
  expect(fontAsset('JetBrainsMono-Variable.woff2')?.length).toBeGreaterThan(10_000);
  expect(fontAsset('InstrumentSerif-Regular.woff2')?.length).toBeGreaterThan(10_000);
  expect(fontAsset('Inter-Regular.ttf')).toBeUndefined();
  expect(fontAsset('../fonts.ts')).toBeUndefined();
  expect(new TextDecoder().decode(brandAsset('vantage-mark-color.svg'))).toContain('<svg');
  expect(new TextDecoder().decode(brandAsset('graft-mark.svg'))).toContain('<svg');
  expect(brandAsset('../../package.json')).toBeUndefined();
  expect(chromeFontCss('/assets/fonts/')).toContain('url(/assets/fonts/InstrumentSerif-Regular.woff2)');
});

function contrast(a: string, b: string): number {
  const lum = (hex: string): number => {
    const n = parseInt(hex.slice(1), 16);
    const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * ch[0]! + 0.7152 * ch[1]! + 0.0722 * ch[2]!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
