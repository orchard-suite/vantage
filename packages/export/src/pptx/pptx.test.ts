import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { loadModelFromFile, type ResolvedDeckView } from '@vantage/model';
import { FileAssetSource } from '@vantage/render';
import { renderPptx } from './pptx.ts';
import { renderSlidesPdf } from './pdf-slides.ts';
import { pdfPageCount } from '../pdf.ts';
import { drawDeck } from '@vantage/render';

const DIR = join(import.meta.dir, '..', '..', '..', '..', 'examples', 'shop');
const assets = new FileAssetSource();
/** The folder is the workspace: the deck's slides name the boxes and views of the diagram beside it. */
const away = { model: (d: string) => (d === 'shop' ? loadModelFromFile(join(DIR, 'shop.vantage.yaml')).model : undefined), resources: () => ({ assets }) };
const RES = { assets, away };

function shop() {
  const model = loadModelFromFile(join(DIR, 'shop-review.vantage.yaml')).model!;
  return { model, deck: model.views.find((v) => v.id === 'shop-review') as ResolvedDeckView };
}

describe('a deck as PowerPoint', () => {
  test('one slide per slide, each on its layout, titles in title placeholders, notes in the notes', () => {
    const { model, deck } = shop();
    const files = unzipSync(renderPptx(model, deck, RES));
    const text = (p: string): string => strFromU8(files[p]!);
    const slides = Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    expect(slides.length).toBe(13);
    expect(text('ppt/slides/slide1.xml')).toContain('<p:ph type="ctrTitle"/>');
    expect(text('ppt/slides/slide8.xml')).toContain('<p:ph type="title"/>');
    expect(text('ppt/slides/slide8.xml')).toContain('<a:buChar char="•"/>');
    expect(text('ppt/slides/_rels/slide8.xml.rels')).toContain('slideLayout4.xml');
    // A chart is native bars, each a shape, and says where its rows came from.
    expect(text('ppt/slides/slide6.xml').match(/prst="rect"/g)!.length).toBeGreaterThanOrEqual(7);
    expect(text('ppt/slides/slide6.xml')).toContain('From data/orders-by-day.json');
    expect(text('ppt/notesSlides/notesSlide4.xml')).toContain('Shoppers buy through the web app.');
    // The diagram on slide 4 is native shapes, its boxes named.
    expect(text('ppt/slides/slide4.xml')).toContain('<p:grpSp>');
    expect(text('ppt/slides/slide4.xml')).toContain('Shoppers');
  });

  test('a numbered list stays numbered: PowerPoint numbers each item from where it starts', () => {
    const { model } = shop();
    const deck = { ...shop().deck, file: undefined, text: '## Steps\n\n1. Plan it\n2. Build it\n3. Ship it' };
    const files = unzipSync(renderPptx(model, deck, RES));
    const slide = strFromU8(files['ppt/slides/slide1.xml']!);
    expect(slide).toContain('<a:buAutoNum type="arabicPeriod" startAt="3"/>');
    expect(slide).not.toContain('>3.<');
  });

  test('the style is the theme: its colors are the scheme and its face both fonts', () => {
    const { model, deck } = shop();
    const files = unzipSync(renderPptx(model, deck, RES));
    const theme = strFromU8(files['ppt/theme/theme1.xml']!);
    expect(theme).toContain('<a:dk1><a:srgbClr val="14213D"/></a:dk1>');
    expect(theme).toContain('<a:accent1><a:srgbClr val="D1461F"/></a:accent1>');
    expect(theme).toContain('<a:latin typeface="Lato"/>');
    expect(Object.keys(files).some((f) => f.startsWith('ppt/media/'))).toBe(true);
  });

  test('a deck as a PDF is one page per slide', async () => {
    const { model, deck } = shop();
    const drawn = drawDeck(model, deck, RES)!;
    const pdf = await renderSlidesPdf(drawn.slides.map((s) => s.svg), { title: deck.title, style: drawn.style });
    expect(pdfPageCount(pdf)).toBe(13);
  });
  test('a key on a slide that resolves is its own run, linked to its thing (VAN-0005)', () => {
    const { model } = shop();
    const deck = { ...shop().deck, file: undefined, text: '## Next\n\nShip SW-12 before UTF-8 moves.' };
    const keys = { get: (k: string) => (k === 'SW-12' ? { url: 'https://hub.example.com/w/shop/work/SW-12' } : undefined) };
    const files = unzipSync(renderPptx(model, deck, { ...RES, keys }));
    const slide = strFromU8(files['ppt/slides/slide1.xml']!);
    const rels = strFromU8(files['ppt/slides/_rels/slide1.xml.rels']!);
    const id = /Id="(rId\d+)" Type="[^"]*\/hyperlink" Target="https:\/\/hub\.example\.com\/w\/shop\/work\/SW-12" TargetMode="External"/.exec(rels)?.[1];
    expect(id).toBeDefined();
    expect(slide).toContain(`<a:hlinkClick r:id="${id}"/></a:rPr><a:t>SW-12</a:t>`);
    expect(slide).toContain('<a:t> before UTF-8 moves.</a:t>');
  });
});
