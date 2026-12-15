import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { loadModelFromFile, type ResolvedDeckView } from '@vantage/model';
import { drawDeck, FileAssetSource } from '@vantage/render';
import { renderPptx } from './pptx.ts';
import { renderSlidesPdf } from './pdf-slides.ts';
import { pdfPageCount } from '../pdf.ts';

const DIR = join(import.meta.dir, '..', '..', '..', '..', 'examples', 'shop');
const assets = new FileAssetSource();
/** The folder is the workspace: the deck's slides name the boxes and views of the diagram beside it. */
const away = { model: (d: string) => (d === 'shop' ? loadModelFromFile(join(DIR, 'shop.vantage.yaml')).model : undefined), resources: () => ({ assets }) };
const keys = { get: (k: string) => (k === 'SW-12' ? { url: 'https://hub.example.com/w/shop/work/SW-12' } : undefined) };
const RES = { assets, away, keys };
const model = loadModelFromFile(join(DIR, 'shop-review.vantage.yaml')).model!;
const deck = model.views.find((v) => v.id === 'shop-review') as ResolvedDeckView;

test('a deck exports every slide, as PowerPoint and as PDF, with its notes and its diagram as shapes', async () => {
  const files = unzipSync(renderPptx(model, deck, RES));
  const text = (p: string): string => strFromU8(files[p]!);
  expect(Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).length).toBe(13);
  expect(text('ppt/slides/_rels/slide8.xml.rels')).toContain('slideLayout4.xml');
  expect(text('ppt/notesSlides/notesSlide4.xml')).toContain('Shoppers buy through the web app.');
  expect(text('ppt/slides/slide4.xml')).toContain('<p:grpSp>');
  const drawn = drawDeck(model, deck, RES)!;
  expect(pdfPageCount(await renderSlidesPdf(drawn.slides.map((s) => s.svg), { title: deck.title, style: drawn.style }))).toBe(13);
});

test('slide text keeps what PowerPoint would lose: a numbered list its numbers, a key its link (VAN-0005)', () => {
  const files = unzipSync(renderPptx(model, { ...deck, file: undefined, text: '## Steps\n\n1. Plan it\n2. Build it\n3. Ship it\n\n---\n\n## Next\n\nShip SW-12 before UTF-8 moves.' }, RES));
  // PowerPoint numbers each item from where it starts, so the number is never also typed.
  const steps = strFromU8(files['ppt/slides/slide1.xml']!);
  expect(steps).toContain('<a:buAutoNum type="arabicPeriod" startAt="3"/>');
  expect(steps).not.toContain('>3.<');
  // The link's relationship is in the slide's own rels, or PowerPoint repairs the file.
  const id = /Id="(rId\d+)" Type="[^"]*\/hyperlink" Target="https:\/\/hub\.example\.com\/w\/shop\/work\/SW-12" TargetMode="External"/.exec(strFromU8(files['ppt/slides/_rels/slide2.xml.rels']!))?.[1];
  expect(id).toBeDefined();
  const next = strFromU8(files['ppt/slides/slide2.xml']!);
  expect(next).toContain(`<a:hlinkClick r:id="${id}"/></a:rPr><a:t>SW-12</a:t>`);
  expect(next).toContain('<a:t> before UTF-8 moves.</a:t>');
});
