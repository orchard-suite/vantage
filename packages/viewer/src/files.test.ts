import { describe, expect, test } from 'bun:test';
import { withFiles } from './files.ts';

const HASH = 'a'.repeat(64);

describe('pictures by address (VAN-3039)', () => {
  test('an address becomes the file route beside the bundle, read with the same file', () => {
    const text = `{"svg":"<image href=\\"vantage-file:${HASH}\\"/>"}`;
    const out = withFiles(text, '/api/bundle?file=team%2Fshop&theme=dark', 'https://hub.example.com/w/team/shop');
    expect(out).toBe(`{"svg":"<image href=\\"/api/bundle/file/${HASH}?file=team%2Fshop\\"/>"}`);
  });

  test('a guest link keeps its token, and text with no address is left alone', () => {
    expect(withFiles(`"vantage-file:${HASH}"`, '/api/bundle?file=g/abc.def', 'https://hub.example.com/g/abc.def')).toBe(`"/api/bundle/file/${HASH}?file=g%2Fabc.def"`);
    expect(withFiles('{"views":[]}', '/api/bundle?file=team/shop', 'https://hub.example.com/')).toBe('{"views":[]}');
  });
});
