import { expect, test } from 'bun:test';
import { renderCheck } from './render.ts';
import { ctx, docPage, file, site } from './fixture.ts';

test('the render check passes a site whose documents drew and finds one that reports an error', async () => {
  // a site whose documents drew, warnings and all, passes
  {
    expect(await renderCheck.run(site(), ctx)).toEqual([]);
  }
  // a document whose drawing reports an error is found, with the error
  {
    const files = [...site(), docPage('shop/broken.html', { views: [], diagnostics: [{ severity: 'error', message: 'the render timed out' }] })];
    expect(await renderCheck.run(files, ctx)).toEqual([
      { check: 'render', path: 'shop/broken.html', message: 'the render timed out' },
      { check: 'render', path: 'shop/broken.md', message: 'the page has no text for agents' },
    ]);
  }
  // a page whose text is empty, or that llms.txt leaves out, is found
  {
    const files = site().map((f) => (f.filename === 'shop/guide.md' ? file('shop/guide.md', '\n') : f.filename === 'llms.txt' ? file('llms.txt', '# Docs\n') : f));
    expect((await renderCheck.run(files, ctx)).map((f) => `${f.path}: ${f.message}`)).toEqual(['shop/guide.md: the page has no text for agents', 'shop/map.md: llms.txt does not list it']);
  }
});

