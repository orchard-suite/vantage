import { describe, expect, test } from 'bun:test';
import { renderCheck } from './render.ts';
import { ctx, docPage, site } from './fixture.ts';

describe('the render check', () => {
  test('a site whose documents drew, warnings and all, passes', async () => {
    expect(await renderCheck.run(site(), ctx)).toEqual([]);
  });

  test('a document whose drawing reports an error is found, with the error', async () => {
    const files = [...site(), docPage('shop/broken.html', { views: [], diagnostics: [{ severity: 'error', message: 'the render timed out' }] })];
    expect(await renderCheck.run(files, ctx)).toEqual([{ check: 'render', path: 'shop/broken.html', message: 'the render timed out' }]);
  });
});
