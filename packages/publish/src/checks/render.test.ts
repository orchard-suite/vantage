import { expect, test } from 'bun:test';
import { renderCheck } from './render.ts';
import { ctx, docPage, site } from './fixture.ts';

test('the render check passes a site whose documents drew and finds one that reports an error', async () => {
  // a site whose documents drew, warnings and all, passes
  {
    expect(await renderCheck.run(site(), ctx)).toEqual([]);
  }
  // a document whose drawing reports an error is found, with the error
  {
    const files = [...site(), docPage('shop/broken.html', { views: [], diagnostics: [{ severity: 'error', message: 'the render timed out' }] })];
    expect(await renderCheck.run(files, ctx)).toEqual([{ check: 'render', path: 'shop/broken.html', message: 'the render timed out' }]);
  }
});

