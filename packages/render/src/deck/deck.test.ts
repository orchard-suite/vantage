import { layoutSlide } from '@vantage/layout';
import { describe, expect, test } from 'bun:test';
import { renderPng } from '../png.ts';
import { loadModelFromText, type ResolvedDeckView } from '@vantage/model';
import { MapAssetSource } from '../hrefs.ts';
import { deckDiagnostics, drawDeck } from './deck.ts';
import { parseDeck } from './parse.ts';

const names = (id: string): string | undefined => ({ 'web-app': 'Web App', 'orders-api': 'Orders API' })[id];

describe('parseDeck', () => {
  test('one slide per ## section, its id from its anchor or its title', () => {
    const d = parseDeck('## The Shop {#cover}\n\nA line.\n\n## Why It Matters\n\nShort words.', names);
    expect(d.slides.map((s) => [s.id, s.title, s.line])).toEqual([['cover', 'The Shop', 1], ['why-it-matters', 'Why It Matters', 5]]);
    expect(d.problems).toEqual([]);
  });

  test('infers each layout from what the slide holds', () => {
    const md = [
      '## Cover', 'Subtitle.',
      '## Statement', 'One short sentence.',
      '## Section',
      '## Bullets', '- one', '- two', '  - under two',
      '## Columns', '### A', 'left', '### B', 'right',
      '## View', '![x](view:requests)',
      '## Picture', '![x](assets/a.png)',
      '## Stats', '```stats', '- { value: 4, label: things }', '```',
      '## Table', '| a | b |', '|---|---|', '| 1 | 2 |',
      '## Quote', '> Said once.', '', 'Someone',
    ].join('\n');
    const d = parseDeck(md, names);
    expect(d.slides.map((s) => s.layout)).toEqual(['cover', 'statement', 'section', 'bullets', 'columns', 'view', 'picture', 'stats', 'table', 'quote']);
    expect(d.slides[3]!.bullets).toEqual([{ text: 'one', level: 0 }, { text: 'two', level: 0 }, { text: 'under two', level: 1 }]);
    expect(d.slides[9]!.quote).toBe('Said once.');
    expect(d.slides[9]!.paragraphs).toEqual(['Someone']);
    expect(d.figures).toEqual(['requests']);
    expect(d.files).toEqual(['assets/a.png']);
  });

  test('a first line names the layout, and an unknown one is a problem with its line', () => {
    const d = parseDeck('## A\n\nlayout: bullets\n\nJust a line.\n\n## B\nlayout: poster\n', names);
    expect(d.slides[0]!.layout).toBe('bullets');
    expect(d.slides[0]!.named).toBe(true);
    expect(d.problems).toEqual([{ line: 8, code: 'deck-layout', message: expect.stringContaining('no layout poster') }]);
  });

  test('box names read as names, and notes follow Notes:', () => {
    const d = parseDeck('## Flow\n\n- The [[web-app]] calls [[orders-api|the API]].\n\nNotes: Say it slowly.\nThen pause.', names);
    expect(d.slides[0]!.bullets[0]!.text).toBe('The Web App calls the API.');
    expect(d.slides[0]!.notes).toBe('Say it slowly.\nThen pause.');
    expect([...d.nodes].sort()).toEqual(['orders-api', 'web-app']);
  });

  test('text before the first slide and a stats block that reads a data set the deck lacks are problems', () => {
    const d = parseDeck('Intro.\n\n## A\n\n```stats\ndata: open_work\n```', names, { names: new Set(), rows: () => undefined });
    expect(d.problems.map((p) => p.code)).toEqual(['deck-preamble', 'deck-block']);
  });
});

const YAML = `title: Shop
nodes:
  - name: Web App
  - name: Orders API
relations:
  - { from: web-app, to: orders-api, label: calls, tags: [requests] }
views:
  - id: requests
    title: Requests
    include: { tags: [requests] }
  - id: review
    kind: deck
    title: Review
    file: pages/review.md
`;

function deckOf(md: string) {
  const model = loadModelFromText(YAML).model!;
  const assets = new MapAssetSource({ 'pages/review.md': new TextEncoder().encode(md) });
  return { model, assets, view: model.views.find((v) => v.id === 'review') as ResolvedDeckView };
}

describe('drawDeck', () => {
  test('draws each slide, with an embedded view drawn from the model', () => {
    const { model, assets, view } = deckOf('## Cover\n\nHello.\n\n## Path\n\n![](view:requests)');
    const deck = drawDeck(model, view, { assets })!;
    expect(deck.slides.map((s) => s.layout)).toEqual(['cover', 'view']);
    expect(deck.slides[1]!.svg).toContain('Orders API');
    expect(deckDiagnostics(model, { assets })).toEqual([]);
  });

  test('a slide that does not fit is an error the save refuses, with its line and what to cut', () => {
    const long = Array.from({ length: 12 }, (_v, i) => `- Point ${i} says a great deal more than one slide can hold in a single breath.`).join('\n');
    const { model, assets } = deckOf(`## Cover\n\nHi.\n\n## Too Much\n\n${long}`);
    const errors = deckDiagnostics(model, { assets }).filter((d) => d.severity === 'error');
    expect(errors.map((e) => e.code)).toEqual(['slide-crowded', 'slide-overflow']);
    expect(errors[1]!.line).toBe(5);
    expect(errors[1]!.message).toMatch(/cut about \d+ of its \d+ words/);
  });

  test('a box, a view, or a file the deck names that does not exist is an error', () => {
    const { model, assets } = deckOf('## Cover\n\nThe [[nope]].\n\n## A\n\n![](view:missing)');
    expect(deckDiagnostics(model, { assets }).filter((d) => d.severity === 'error').map((e) => e.message)).toEqual(['deck review points at what does not exist: box nope, view missing']);
  });

  test('a deck in a diagram that names none of its boxes or pictures is told to move to a document of its own (VAN-3041)', () => {
    const { model, assets } = deckOf('## Cover\n\nHello.');
    expect(deckDiagnostics(model, { assets }).map((d) => [d.severity, d.code])).toEqual([['warning', 'deck-elsewhere']]);
    const named = deckOf('## Cover\n\nThe [[orders-api]].');
    expect(deckDiagnostics(named.model, { assets: named.assets })).toEqual([]);
  });

  test('a picture served by address is drawn by its address, sized from its own bytes', () => {
    const png = renderPng('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="10"><rect width="40" height="10"/></svg>', { scale: 1 }).bytes;
    const md = '## Shot\n\n![The screen](assets/shot.png)';
    const model = loadModelFromText(YAML).model!;
    const view = model.views.find((v) => v.id === 'review') as ResolvedDeckView;
    const files = { 'pages/review.md': new TextEncoder().encode(md), 'assets/shot.png': png };
    const inlined = drawDeck(model, view, { assets: new MapAssetSource(files) })!.slides[0]!;
    const addressed = drawDeck(model, view, { assets: new MapAssetSource(files, { 'assets/shot.png': `vantage-file:${'a'.repeat(64)}` }) })!.slides[0]!;
    expect(addressed.svg).toContain(`vantage-file:${'a'.repeat(64)}`);
    expect(addressed.svg).not.toContain('data:image/png');
    expect(addressed.frame.items).toEqual(inlined.frame.items);
  });

  test('a deck whose file the document does not carry is an error', () => {
    const model = loadModelFromText(YAML).model!;
    expect(deckDiagnostics(model, { assets: new MapAssetSource({}) }).map((e) => e.code)).toEqual(['deck-file-missing']);
  });
});

describe('a drawn slide', () => {
  test('is its picture over the whole slide, with no title and no frame, and refuses words beside it', () => {
    const d = parseDeck('## Garden\n\nlayout: drawn\n\n![The garden](assets/garden.png)\n\nA word.', names);
    const slide = d.slides[0]!;
    expect(slide.layout).toBe('drawn');
    const frame = layoutSlide(slide, { number: 2, deckTitle: 'D', figureSize: () => ({ w: 3840, h: 2160 }) });
    expect(frame.items).toEqual([{ kind: 'figure', figure: slide.figure!, x: 0, y: 0, w: 1920, h: 1080 }]);
    expect(frame.problems.map((p) => p.code)).toEqual(['slide-layout']);
  });
});
