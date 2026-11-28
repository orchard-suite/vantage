import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { loadModelFromFile, type ResolvedDeckView } from '@vantage/model';
import { FileAssetSource, parseDeck } from '@vantage/render';
import { renderPptx } from '@vantage/export';
import { importDiagram } from '@vantage/import';

const SHOP = join(import.meta.dir, '..', '..', '..', 'examples', 'shop', 'shop.vantage.yaml');

function exported(): Uint8Array {
  const model = loadModelFromFile(SHOP).model!;
  return renderPptx(model, model.views.find((v) => v.id === 'shop-review') as ResolvedDeckView, { assets: new FileAssetSource() });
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
