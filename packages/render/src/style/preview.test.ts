import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { loadModelFromFile, loadModelFromText } from '@vantage/model';
import { FileAssetSource } from '../assets.ts';
import { FileStyleSource } from './file-styles.ts';
import { MapAssetSource } from '../hrefs.ts';
import { previewStyle } from './preview.ts';

const SHOP = join(import.meta.dir, '..', '..', '..', '..', 'examples', 'shop', 'shop-review.vantage.yaml');

describe('a style draft in the builder', () => {
  test('every layout drawn in the draft, each color against what it needs, and the decks that follow it', () => {
    const draft = new FileStyleSource(join(SHOP, '..')).get('../styles/acme/acme')!;
    const shop = loadModelFromFile(SHOP).model!;
    const assets = new FileAssetSource();
    const away = { model: (d: string) => (d === 'shop' ? loadModelFromFile(join(SHOP, '..', 'shop.vantage.yaml')).model : undefined), resources: () => ({ assets }) };
    const p = previewStyle('../styles/acme/acme', draft, undefined, [{ address: 'shop', model: shop, resources: { assets, away } }]);
    expect(p.problems).toEqual([]);
    expect(p.contrast.map((c) => c.name)).toContain('ink on canvas');
    expect(p.contrast.every((c) => c.ok)).toBe(true);
    // Eleven layouts, each captioned, on one sheet in the draft's face.
    expect([...p.sample.matchAll(/>\d+\. ([a-z]+)</g)].map((m) => m[1])).toEqual(['cover', 'section', 'statement', 'bullets', 'columns', 'view', 'picture', 'stats', 'chart', 'table', 'quote']);
    expect(p.sample.includes('font-family:"Lato"')).toBe(true);
    expect(p.decks[0]).toMatchObject({ address: 'shop', slides: 13, problems: [] });
    expect(p.decks[0]!.sheet.startsWith('<svg')).toBe(true);
  });

  test('a draft whose ink does not read says so, and a face that crowds a slide names the slide that would overflow', () => {
    const draft = loadModelFromText('title: Pale\nstyle:\n  colors: { canvas: "#ffffff", ink: "#bbbbbb", muted: "#444444", accent: "#d1461f" }\n').model!;
    const deck = loadModelFromText('title: D\nviews:\n  - id: d\n    kind: deck\n    title: D\n    style: brand/pale\n    text: "## Big\\n\\nlayout: statement\\n\\n' + 'Every word here is long enough to fill the slide. '.repeat(20) + '"\n').model!;
    const p = previewStyle('brand/pale', { model: draft, assets: new MapAssetSource({}) }, undefined, [{ address: 'team/d', model: deck, resources: {} }]);
    expect(p.contrast.find((c) => c.name === 'ink on canvas')).toMatchObject({ ok: false, needs: 4.5 });
    expect(p.problems.join(' ')).toContain('colors.ink reads at');
    expect(p.decks[0]!.problems.join(' ')).toContain('slide big (statement): the statement does not fit');
  });
});
