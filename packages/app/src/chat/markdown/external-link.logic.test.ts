// upstream: t3code markdown.links@67bcb9f534a8b47e70216b15a085c615296f94b3
import { describe, expect, test } from 'bun:test';
import { markdownLinkTarget, resolveExternalWebLinkHost, resolveExternalWebLinkHref } from './external-link.logic.ts';

describe('a web link in an answer', () => {
  test.each([['https://example.com/docs?topic=security#links', 'https://example.com/docs?topic=security#links']])('resolves the safe external web-link href for %s as %s', (href, expected) => {
    expect(resolveExternalWebLinkHref(href)).toBe(expected);
  });

  test.each(['javascript:alert(document.domain)', ' \nJaVaScRiPt:alert(document.domain)', '/relative/path'])('rejects unsafe external web-link href %s', (href) => {
    expect(resolveExternalWebLinkHref(href)).toBeNull();
  });

  test('names the host, and reads a link with no scheme as https', () => {
    expect(resolveExternalWebLinkHost('https://docs.example.com/a')).toBe('docs.example.com');
    expect(resolveExternalWebLinkHost('//example.com/a')).toBe('example.com');
    expect(resolveExternalWebLinkHost('mailto:ada@example.com')).toBeNull();
    expect(resolveExternalWebLinkHost(undefined)).toBeNull();
  });
});

describe('where a link in an answer goes', () => {
  const hub = 'https://hub.example.com';

  test('a web link opens outside', () => {
    expect(markdownLinkTarget('https://example.com/docs', hub)).toEqual({ kind: 'outside', href: 'https://example.com/docs', host: 'example.com' });
    expect(markdownLinkTarget('mailto:ada@example.com', hub)).toEqual({ kind: 'outside', href: 'mailto:ada@example.com', host: null });
  });

  test("a link to one of the hub's pages moves in place, by path or by full address", () => {
    expect(markdownLinkTarget('/w/shop/work/SW-12?tab=runs#log', hub)).toEqual({ kind: 'page', href: '/w/shop/work/SW-12?tab=runs#log' });
    expect(markdownLinkTarget('https://hub.example.com/w/shop', hub)).toEqual({ kind: 'page', href: '/w/shop' });
    expect(markdownLinkTarget('/sprout', hub)).toEqual({ kind: 'page', href: '/sprout' });
  });

  test('a link to a conversation names it', () => {
    expect(markdownLinkTarget('/sprout/c-42', hub)).toEqual({ kind: 'conversation', id: 'c-42', href: '/sprout/c-42' });
    expect(markdownLinkTarget('https://hub.example.com/sprout/c%2D42', hub)).toEqual({ kind: 'conversation', id: 'c-42', href: '/sprout/c%2D42' });
    expect(markdownLinkTarget('https://other.example.com/sprout/c-42', hub).kind).toBe('outside');
  });

  test('a link to a part of the answer scrolls to it', () => {
    expect(markdownLinkTarget('#setup', hub)).toEqual({ kind: 'fragment', href: '#setup' });
  });

  test('a script, a path beside the page shown, and an empty link open nothing', () => {
    for (const href of ['javascript:alert(1)', 'docs/guide.md', './guide.md', '#', '', undefined]) {
      expect(markdownLinkTarget(href, hub), String(href)).toEqual({ kind: 'none' });
    }
    expect(markdownLinkTarget('//example.com/a', hub).kind).toBe('outside');
  });
});
