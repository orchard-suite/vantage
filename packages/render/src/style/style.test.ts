import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadModelFromText } from '@vantage/model';
import { INTER } from '@vantage/layout';
import { MapAssetSource } from '../hrefs.ts';
import { resolveStyle, styledChrome, styledTheme, type HeldStyle, type StyleSource } from './style.ts';
import { ttfWidths } from './ttf.ts';

const FACE = new Uint8Array(readFileSync(join(import.meta.dir, '..', '..', 'assets', 'fonts', 'Inter-Regular.ttf')));
const LOGO = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" width="96" height="48"/>');

function held(yaml: string): HeldStyle {
  return { model: loadModelFromText(yaml).model!, assets: new MapAssetSource({ 'f.ttf': FACE, 'logo.svg': LOGO }) };
}

const BASE = `title: Base
style:
  open: [logo]
  colors: { canvas: "#ffffff", ink: "#111111", muted: "#555555", accent: "#cc3300" }
  font: { family: Base Sans, regular: f.ttf }
  frame: { footer: "Base: {deck}", number: false, line: Internal }
`;

function source(styles: Record<string, string>, fallback?: string): StyleSource {
  return { get: (ref) => (styles[ref] ? held(styles[ref]) : undefined), ...(fallback ? { fallback } : {}) };
}

test('a style resolves to its colors, its face and the widths it draws with, and its frame; a variant changes only what its style opens', () => {
  // a face reads to the widths it draws with
  {
    const w = ttfWidths(FACE)!;
    expect(w['a']).toBeCloseTo(INTER.regular['a']!, 2);
    expect(ttfWidths(new TextEncoder().encode('not a face'))).toBeUndefined();
  }
  // a style resolves to its colors, its face, and its frame; a deck that names none takes the fallback
  {
    const r = resolveStyle(undefined, source({ 'brand/base': BASE }, 'brand/base'));
    expect(r.problems).toEqual([]);
    const theme = styledTheme('light', r.style);
    expect([theme.canvas, theme.ink, theme.accent]).toEqual(['#ffffff', '#111111', '#cc3300']);
    expect(theme.fontFamily).toStartWith('"Base Sans"');
    expect(r.style!.fontCss).toContain('font-family:"Base Sans"');
    expect(styledChrome(r.style, 'Review')).toEqual({ footer: 'Base: Review', number: false, line: 'Internal' });
    expect(resolveStyle('none', source({}, 'brand/base'))).toEqual({ problems: [] });
  }
  // a variant changes only what its style opens
  {
    const variant = 'title: Client\nstyle:\n  extends: brand/base\n  logo: { file: logo.svg, height: 32 }\n  colors: { canvas: "#000000", ink: "#ffffff", muted: "#cccccc", accent: "#ffcc00" }\n';
    const r = resolveStyle('brand/client', source({ 'brand/base': BASE, 'brand/client': variant }));
    expect(r.problems.map((p) => p.code)).toEqual(['style-closed']);
    expect(r.style!.style.colors!.canvas).toBe('#ffffff');
    expect(styledChrome(r.style, 'X')!.logo).toEqual({ h: 32, w: 64, place: 'top-right', cover: true });
  }
});

test('an unknown style, a missing face, and colors that do not read are refused', () => {
  expect(resolveStyle('brand/nope', source({})).problems.map((p) => p.code)).toEqual(['style-unknown']);
  expect(resolveStyle('brand/x', source({ 'brand/x': BASE.replace('f.ttf', 'missing.ttf') })).problems.map((p) => p.code)).toEqual(['style-file']);
  const pale = loadModelFromText(BASE.replace('"#111111"', '"#eeeeee"'));
  expect(pale.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code)).toEqual(['style-contrast']);
  // a part's words that do not read on its fill, a card painted the canvas, and a cover picture that is not a picture are refused
  const parts = loadModelFromText(`${BASE}  components:\n    band: { fill: accent, ink: "#ee5522" }\n    card: { fill: canvas }\n    cover: { picture: { file: assets/cover.pdf } }\n`);
  expect(parts.diagnostics.filter((d) => d.severity === 'error').map((d) => d.path)).toEqual(['style.components.band.ink', 'style.components.card.fill', 'style.components.cover.picture.file']);
});
