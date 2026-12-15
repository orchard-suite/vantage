import { expect, test } from 'bun:test';
import { pdfPageCount, renderPdf } from './pdf.ts';
import { icons, layoutsOf } from './fixture.test-helper.ts';

test('a PDF has a page for every view, sized to hold the whole picture', async () => {
  const [a, b, c] = layoutsOf('harbor', ['context', 'requests', 'cutover']);
  expect(pdfPageCount(await renderPdf([{ layout: a! }, { layout: b! }, { layout: c! }], { icons, page: 'A4' }))).toBe(3);
  // A fit page is the layout plus its margins; a named page turns to the picture unless a turn is forced.
  const text = async (options: Parameters<typeof renderPdf>[1]): Promise<string> => Buffer.from(await renderPdf([{ layout: a! }], options)).toString('latin1');
  expect(await text({ page: 'fit', margin: 10 })).toMatch(new RegExp(`/MediaBox \\[0 0 ${a!.width + 20} `));
  expect(await text({ page: 'Letter' })).toContain(a!.width > a!.height ? '/MediaBox [0 0 792 612]' : '/MediaBox [0 0 612 792]');
  expect(await text({ page: 'Letter', orientation: 'portrait' })).toContain('/MediaBox [0 0 612 792]');
});
