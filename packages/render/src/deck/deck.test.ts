import { layoutSlide } from '@vantage/layout';
import { expect, test } from 'bun:test';
import { loadModelFromText, type ResolvedDeckView } from '@vantage/model';
import { MapAssetSource } from '../hrefs.ts';
import { deckDiagnostics } from './deck.ts';
import { parseDeck } from './parse.ts';

const names = (id: string): string | undefined => ({ 'web-app': 'Web App', 'orders-api': 'Orders API' })[id];

test('a deck that cannot be drawn as written is a problem with its line, and a crowded slide is refused with what to cut', () => {
  // a first line names the layout, and an unknown one is a problem with its line
  {
    const d = parseDeck('## A\n\nlayout: bullets\n\nJust a line.\n\n## B\nlayout: poster\n', names);
    expect(d.slides[0]!.layout).toBe('bullets');
    expect(d.slides[0]!.named).toBe(true);
    expect(d.problems).toEqual([{ line: 8, code: 'deck-layout', message: expect.stringContaining('no layout poster') }]);
  }
  // text before the first slide and a stats block that reads a data set the deck lacks are problems
  {
    const d = parseDeck('Intro.\n\n## A\n\n```stats\ndata: open_work\n```', names, { names: new Set(), rows: () => undefined });
    expect(d.problems.map((p) => p.code)).toEqual(['deck-preamble', 'deck-block']);
  }
  // a slide that does not fit is an error the save refuses, with its line and what to cut
  {
    const long = Array.from({ length: 12 }, (_v, i) => `- Point ${i} says a great deal more than one slide can hold in a single breath.`).join('\n');
    const { model, assets } = deckOf(`## Cover\n\nHi.\n\n## Too Much\n\n${long}`);
    const errors = deckDiagnostics(model, { assets }).filter((d) => d.severity === 'error');
    expect(errors.map((e) => e.code)).toEqual(['slide-crowded', 'slide-overflow']);
    expect(errors[1]!.line).toBe(5);
    expect(errors[1]!.message).toMatch(/cut about \d+ of its \d+ words/);
  }
  // is its picture over the whole slide, with no title and no frame, and refuses words beside it
  {
    const d = parseDeck('## Garden\n\nlayout: drawn\n\n![The garden](assets/garden.png)\n\nA word.', names);
    const slide = d.slides[0]!;
    expect(slide.layout).toBe('drawn');
    const frame = layoutSlide(slide, { number: 2, deckTitle: 'D', figureSize: () => ({ w: 3840, h: 2160 }) });
    expect(frame.items).toEqual([{ kind: 'figure', figure: slide.figure!, x: 0, y: 0, w: 1920, h: 1080 }]);
    expect(frame.problems.map((p) => p.code)).toEqual(['slide-layout']);
  }
  // a > line beside bullets is the slide's callout, drawn under them; alone, with its source, it stays the slide's quote
  {
    const d = parseDeck('## Moves\n\n- One\n- Two\n\n> Remember this.\n\n## Said\n\n> Fast always.\n\nThe first note', names);
    const [moves, said] = d.slides;
    expect([moves!.layout, moves!.callout, moves!.quote]).toEqual(['bullets', 'Remember this.', undefined]);
    expect([said!.layout, said!.quote]).toEqual(['quote', 'Fast always.']);
    const frame = layoutSlide(moves!, { number: 2, deckTitle: 'D', figureSize: () => undefined });
    const box = frame.items.find((it) => it.kind === 'panel' && it.role === 'callout')!;
    const last = frame.items.filter((it) => it.kind === 'text' && it.role === 'bullet').pop()!;
    expect(box.kind === 'panel' && last.kind === 'text' && box.y > last.y + last.text.height).toBe(true);
    expect(frame.problems).toEqual([]);
  }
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

test('a deck that names what does not exist, lacks its file, or sits in a diagram is told so', () => {
  // a box, a view, or a file the deck names that does not exist is an error
  {
    const { model, assets } = deckOf('## Cover\n\nThe [[nope]].\n\n## A\n\n![](view:missing)');
    expect(deckDiagnostics(model, { assets }).filter((d) => d.severity === 'error').map((e) => e.message)).toEqual(['deck review points at what does not exist: box nope, view missing']);
  }
  // a deck in a diagram is told to move to a document of its own, whatever it names (VAN-3110)
  {
    const { model, assets } = deckOf('## Cover\n\nThe [[orders-api]].');
    expect(deckDiagnostics(model, { assets }).map((d) => [d.severity, d.code])).toEqual([['warning', 'deck-elsewhere']]);
  }
  // a deck whose file the document does not carry is an error
  {
    const model = loadModelFromText(YAML).model!;
    expect(deckDiagnostics(model, { assets: new MapAssetSource({}) }).map((e) => e.code)).toEqual(['deck-file-missing']);
  }
});

