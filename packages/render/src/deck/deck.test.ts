import { layoutSlide } from '@vantage/layout';
import { expect, test } from 'bun:test';
import { loadModelFromText, type ResolvedDeckView } from '@vantage/model';
import { MapAssetSource } from '../hrefs.ts';
import { deckDiagnostics } from './deck.ts';
import { parseDeck } from './parse.ts';
import { slidePage } from './slide-page.ts';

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


test('an HTML slide that leaves its face to each browser is refused, and one whose faces it or the slide font set carries is not', () => {
  const fonts = (files: Record<string, string>): string[] => {
    const { model } = deckOf('');
    const assets = new MapAssetSource({ 'pages/review.md': new TextEncoder().encode('## A {#a}\n\nlayout: drawn\n\n![A](slides/a.html)\n'), ...Object.fromEntries(Object.entries(files).map(([p, t]) => [p, new TextEncoder().encode(t)])) });
    return deckDiagnostics(model, { assets }).filter((d) => d.code === 'deck-slide-font').map((d) => d.message.slice(d.message.indexOf(': ') + 2));
  };
  const at = 'slide a, slides/a.html: ';
  expect(fonts({ 'slides/a.html': '<style>h1{font:600 64px/1.1 serif}</style><h1>Hi</h1>' })).toEqual([`${at}it names serif first, which leaves the face to each browser`]);
  expect(fonts({ 'slides/a.html': '<h1>Hi</h1>' })).toEqual([`${at}it names no face, so each browser would pick its own`]);
  // A face named through a custom property is the property's face.
  expect(fonts({ 'slides/a.html': '<style>:root{--f:"Brand Face", sans-serif} body{font-family:var(--f)}</style>' })).toEqual([`${at}it names "Brand Face" first, which neither the slide nor the slide font set carries`]);
  // Carried by its own stylesheet, or one of the set, by any name it answers to.
  expect(fonts({
    'slides/a.html': '<link rel="stylesheet" href="../style/deck.css"><style>body{font-family:var(--f)}</style><p style="font-family: \'Noto Sans\', sans-serif">x</p><code style="font: 12px Courier New">y</code>',
    'style/deck.css': '@font-face{font-family:"Brand Face";src:url(brand.woff2)} :root{--f:"Brand Face", sans-serif} h1{font-family:Arial, sans-serif}',
  })).toEqual([]);
});

test('the page of an HTML slide carries its own stylesheets, pictures, and faces, and keeps a quoted style attribute whole', () => {
  const files: Record<string, string> = {
    'slides/a.html': '<!doctype html><html><head><link rel="stylesheet" href="../style/deck.css"></head><body style="background:url(\'bg.png\')"><img src="../../outside.png"><a href="b.html">b</a></body></html>',
    'style/deck.css': '@font-face{font-family:"Brand Face";src:url(fonts/brand.woff2?v=2) format("woff2")}',
    'style/fonts/brand.woff2': 'FONT',
    'slides/bg.png': 'PNG',
  };
  const page = slidePage('slides/a.html', (p) => (files[p] === undefined ? undefined : new TextEncoder().encode(files[p])))!;
  const css = /href="data:text\/css;base64,([^"]+)"/.exec(page)?.[1];
  // The stylesheet comes in with its face written into it, from the stylesheet's own folder.
  expect(atob(css ?? '')).toContain(`url(data:font/woff2;base64,${btoa('FONT')})`);
  expect(page).toContain(`style="background:url(data:image/png;base64,${btoa('PNG')})"`);
  // A path above the document, and a page it links to, stay as written: they load nothing.
  expect(page).toContain('src="../../outside.png"');
  expect(page).toContain('href="b.html"');
  // The slide font set is named at the head, after <head>.
  expect(page.indexOf('<head><style>@font-face')).toBeGreaterThan(0);
});
