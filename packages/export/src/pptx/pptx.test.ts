import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { strFromU8, unzipSync } from 'fflate';
import { loadModelFromFile, type ResolvedDeckView } from '@vantage/model';
import { FileAssetSource } from '@vantage/render';
import { renderPptx } from './pptx.ts';
import { renderSlidesPdf } from './pdf-slides.ts';
import { pdfPageCount } from '../pdf.ts';
import { drawDeck } from '@vantage/render';

const SHOP = join(import.meta.dir, '..', '..', '..', '..', 'examples', 'shop', 'shop.vantage.yaml');

function shop() {
  const model = loadModelFromFile(SHOP).model!;
  return { model, deck: model.views.find((v) => v.id === 'shop-review') as ResolvedDeckView };
}

describe('a deck as PowerPoint', () => {
  test('one slide per slide, each on its layout, titles in title placeholders, notes in the notes', () => {
    const { model, deck } = shop();
    const files = unzipSync(renderPptx(model, deck, { assets: new FileAssetSource() }));
    const text = (p: string): string => strFromU8(files[p]!);
    const slides = Object.keys(files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
    expect(slides.length).toBe(10);
    expect(text('ppt/slides/slide1.xml')).toContain('<p:ph type="ctrTitle"/>');
    expect(text('ppt/slides/slide5.xml')).toContain('<p:ph type="title"/>');
    expect(text('ppt/slides/slide5.xml')).toContain('<a:buChar char="•"/>');
    expect(text('ppt/slides/_rels/slide5.xml.rels')).toContain('slideLayout4.xml');
    expect(text('ppt/notesSlides/notesSlide3.xml')).toContain('Shoppers buy through the web app.');
    // The diagram on slide 3 is native shapes, its boxes named.
    expect(text('ppt/slides/slide3.xml')).toContain('<p:grpSp>');
    expect(text('ppt/slides/slide3.xml')).toContain('Shoppers');
  });

  test('the style is the theme: its colors are the scheme and its face both fonts', () => {
    const { model, deck } = shop();
    const files = unzipSync(renderPptx(model, deck, { assets: new FileAssetSource() }));
    const theme = strFromU8(files['ppt/theme/theme1.xml']!);
    expect(theme).toContain('<a:dk1><a:srgbClr val="14213D"/></a:dk1>');
    expect(theme).toContain('<a:accent1><a:srgbClr val="D1461F"/></a:accent1>');
    expect(theme).toContain('<a:latin typeface="Lato"/>');
    expect(Object.keys(files).some((f) => f.startsWith('ppt/media/'))).toBe(true);
  });

  test('a deck as a PDF is one page per slide', async () => {
    const { model, deck } = shop();
    const drawn = drawDeck(model, deck, { assets: new FileAssetSource() })!;
    const pdf = await renderSlidesPdf(drawn.slides.map((s) => s.svg), { title: deck.title, style: drawn.style });
    expect(pdfPageCount(pdf)).toBe(10);
  });
});
