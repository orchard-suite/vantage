import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { loadModelFromFile, type ResolvedDeckView } from '@vantage/model';
import { FileAssetSource, parseDeck, renderPng } from '@vantage/render';
import { resourcesFor } from './core.ts';
import { renderPptx } from '@vantage/export';
import { importDiagram } from '@vantage/import';

const SHOP = join(import.meta.dir, '..', '..', '..', 'examples', 'shop', 'shop-review.vantage.yaml');

function exported(): Uint8Array {
  const model = loadModelFromFile(SHOP).model!;
  return renderPptx(model, model.views.find((v) => v.id === 'shop-review') as ResolvedDeckView, resourcesFor(model, SHOP));
}

describe('PowerPoint in and out', () => {
  test('a deck written as PowerPoint reads back as a deck: titles, bullets at their levels, a table, a picture, and notes', () => {
    const r = importDiagram(exported(), { filename: 'review.pptx' });
    expect(r.report.format).toBe('pptx');
    const view = r.document.views[0]!;
    expect(view.kind).toBe('deck');
    const md = new TextDecoder().decode(r.assets[`pages/${view.id}.md`]!);
    const deck = parseDeck(md, () => undefined);
    expect(deck.problems).toEqual([]);
    expect(deck.slides.map((s) => s.title)).toContain('How an order moves');
    const order = deck.slides.find((s) => s.title === 'How an order moves')!;
    expect(order.bullets.map((b) => b.level)).toEqual([0, 0, 0, 1, 0]);
    expect(deck.slides.find((s) => s.title === 'Changes next quarter')!.table!.rows.length).toBe(3);
    expect(deck.slides.find((s) => s.title === 'Who uses it')!.notes).toContain('Shoppers buy through the web app.');
    // The footer and the logo are the frame, not words on a slide.
    expect(md).not.toContain('Internal. Do not share');
    // A diagram drawn as shapes cannot come back as a view; the report says so.
    expect(r.report.pages.flatMap((p) => p.dropped).some((d) => /^a group of \d+ shapes$/.test(d))).toBe(true);
  });

  test('a drawn slide leaves as its picture over the whole slide, and a slide that is one such picture comes back drawn, exactly as made', () => {
    const model = loadModelFromFile(SHOP).model!;
    const view = { ...(model.views.find((v) => v.id === 'shop-review') as ResolvedDeckView), file: undefined, text: '## The garden {#garden}\n\nlayout: drawn\n\n![The garden](assets/wide.png)\n\nNotes: Say it slowly.\n' };
    const wide = renderPng('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="#2d6a4f"/></svg>').bytes;
    const files = new FileAssetSource();
    const out = renderPptx(model, view, { assets: { read: (p) => (p.endsWith('assets/wide.png') ? wide : files.read(p)) } });
    const r = importDiagram(out, { filename: 'drawn.pptx' });
    const md = new TextDecoder().decode(r.assets[`pages/${r.document.views[0]!.id}.md`]!);
    const slide = parseDeck(md, () => undefined).slides[0]!;
    expect(slide.layout).toBe('drawn');
    expect(slide.notes).toBe('Say it slowly.');
    expect(r.report.pages[0]!.dropped).toEqual([]);
  });

  test('a template reads as a style: its theme colors, its master picture as the logo, and a hint for its face', () => {
    const r = importDiagram(exported(), { filename: 'brand.potx' });
    expect(r.report.format).toBe('potx');
    const style = r.document.style!;
    expect(style.colors).toMatchObject({ canvas: '#ffffff', ink: '#14213d', accent: '#d1461f' });
    expect(style.logo?.file).toBe('assets/logo.png');
    expect(r.assets['assets/logo.png']).toBeDefined();
    expect(r.report.hints.join(' ')).toContain('Lato');
    expect(r.report.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });
});
