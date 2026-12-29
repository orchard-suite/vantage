import { describe, expect, test } from 'bun:test';
import { unzipSync } from 'fflate';
import { renderPng } from '@vantage/render';
import { GOALS_FIXTURE, ROADMAP_FIXTURE } from '@vantage/layout';
import { SAMPLE_YAML } from '../testing.ts';
import { produce, type ProduceInput } from './produce-task.ts';
import { NO_RESOURCES } from './resources.ts';

const enc = new TextEncoder();
const box = (width: number): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${width / 2}"><rect width="${width}" height="${width / 2}"/></svg>`;
const input = (stored: ProduceInput['stored']): ProduceInput => ({ yaml: SAMPLE_YAML, imports: {}, observed: { entities: {}, relations: {} }, resources: NO_RESOURCES, thresholdDays: 7, slug: 'sample', formats: ['png'], views: ['context'], titleBlock: false, stamp: { title: 'Sample', version: 'v1', publishedAt: '2026-11-01T00:00:00.000Z' }, publishedOn: '2026-11-01', refreshUrl: 'https://hub.example.com/r', stored });

describe('produce', () => {
  test('a stored PNG drawn smaller than 2x by the pixel budget is reused with a warning', async () => {
    const out = await produce(input({ 'context.svg': enc.encode(box(400)), 'context.png': renderPng(box(200), { scale: 1 }).bytes }));
    expect(out.reused).toBe(1);
    expect(out.warnings).toEqual(['view context is large, so its PNG is drawn at 0.50x instead of 2x (200 by 100 pixels)']);
  });

  test('a roadmap exports as a picture of the items the hub read for its reader, and stays out of a pdf', async () => {
    const yaml = 'title: Comet roadmap\nkind: { prefix: CMT, name: Comet slices, base: roadmap-item }\n';
    const base = { ...input({}), yaml, views: ['roadmap'], live: { roadmaps: { roadmap: ROADMAP_FIXTURE } } };
    const svg = await produce({ ...base, formats: ['svg'] });
    expect(svg.files).toHaveLength(1);
    const text = new TextDecoder().decode(svg.files[0]!.bytes);
    expect(text).toContain('data-look="timeline"');
    expect(text).toContain('Slice 9: The lab');
    const pdf = await produce({ ...base, formats: ['pdf'] });
    expect(pdf.warnings).toContain('roadmap roadmap left out of the pdf: export it as an svg or a png');
    const none = await produce({ ...base, formats: ['svg'], live: {} });
    expect(none.files).toEqual([]);
  });

  test('a goals view exports as a picture of the goals the hub read for its reader, and stays out of a pdf', async () => {
    const yaml = 'title: Our goals\nviews:\n  - id: goals\n    kind: goals\n    title: Our goals\n    cut: everyone\n';
    const base = { ...input({}), yaml, views: ['goals'], live: { goals: { goals: GOALS_FIXTURE } } };
    const svg = await produce({ ...base, formats: ['svg'] });
    expect(svg.files.map((f) => f.viewId)).toEqual(['goals']);
    expect(new TextDecoder().decode(svg.files[0]!.bytes)).toContain(`data-to="${GOALS_FIXTURE.goals[1]!.key}"`);
    expect((await produce({ ...base, formats: ['pdf'] })).warnings).toContain('goals goals left out of the pdf: export it as an svg or a png');
    expect((await produce({ ...base, formats: ['svg'], live: {} })).files).toEqual([]);
  });

  test('a deck leaves as PowerPoint, and a document with none says so', async () => {
    const yaml = 'title: Shop review\nviews:\n  - id: review\n    kind: deck\n    title: The shop in five minutes\n    text: |\n      # The shop\n\n      ---\n\n      ## What is next\n\n      - Till 4.2\n';
    const out = await produce({ ...input({}), yaml, formats: ['pptx'], views: [] });
    expect(out.error).toBeUndefined();
    expect(out.files.map((f) => [f.kind, f.viewId, f.filename, f.contentType])).toEqual([['pptx', 'review', 'sample.review.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation']]);
    expect(new TextDecoder().decode(out.files[0]!.bytes.slice(0, 2))).toBe('PK');
    const none = await produce({ ...input({}), formats: ['pptx'] });
    expect(none.warnings).toContain('pptx skipped: the document has no deck');
  });

  test('a deck leaves as a file per slide or one pdf, each slide the picture itself, and a slide with no picture is named', async () => {
    const yaml = 'title: Shop review\nviews:\n  - id: review\n    kind: deck\n    title: Review\n    text: |\n      ## Prices {#prices}\n\n      layout: drawn\n\n      ![Prices](slides/prices.html)\n\n      ---\n\n      ## What is next {#next}\n\n      - Till 4.2\n';
    const picture = renderPng(box(200), { scale: 1 }).bytes;
    const files = { 'slides/prices.html': enc.encode('<h1>Prices</h1>') };
    const base = { ...input({}), yaml, resources: { ...NO_RESOURCES, files, slides: { 'slides/prices.html': picture } } };
    const made = async (over: Partial<ProduceInput>) => {
      const out = await produce({ ...base, ...over });
      return { ...out, names: out.files.map((f) => f.filename) };
    };
    const png = await made({ formats: ['png'], views: ['review'] });
    expect([png.names, png.warnings]).toEqual([['sample.review.1-prices.png', 'sample.review.2-next.png'], []]);
    expect(png.files[0]!.bytes).toEqual(picture);
    const svg = await made({ formats: ['svg'], views: [] });
    expect(new TextDecoder().decode(svg.files[0]!.bytes)).toContain(Buffer.from(picture).toString('base64'));
    expect((await made({ formats: ['svg'], views: ['review'], slide: 'next' })).names).toEqual(['sample.review.2-next.svg']);
    expect((await made({ formats: ['pdf'], views: [] })).names).toEqual(['sample.review.pdf']);
    const pptx = await made({ formats: ['pptx'], views: ['review'] });
    expect(Object.values(unzipSync(pptx.files[0]!.bytes)).some((b) => Buffer.from(b).equals(Buffer.from(picture)))).toBe(true);
    const blank = await made({ formats: ['pdf'], views: ['review'], resources: { ...base.resources, slides: {} } });
    expect(blank.warnings).toEqual(['slide prices is blank: its picture could not be drawn']);
    expect((await made({ formats: ['vsdx'], views: ['review'] })).files).toEqual([]);
  });
});
